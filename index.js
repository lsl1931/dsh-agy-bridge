/**
 * dsh-agy-mode — host half.
 *
 * AGY mode routes a conversation's requests to the external `agy` CLI (Google
 * Antigravity) instead of doing the work in this Harness:
 *
 *   1. a composer switch in `conversation.input.left` (client half) flips the
 *      mode on and off for one Session;
 *   2. while it is on, a prompt section tells the model to summarize the user's
 *      request and to call the `agy` tool exactly once;
 *   3. the tool runs `agy --print=<prompt>` in the session working directory and
 *      returns agy's answer;
 *   4. the switch's menu reads `agy models` / `agy usage` for the model,
 *      reasoning-effort and quota controls.
 *
 * Hard-won details encoded here (agy 1.5.29 verified on Windows):
 *   - `agy --print` needs a detached stdin. A child that inherits a stdin pipe
 *     can hang forever, and `--print-timeout` does not bound that hang, so the
 *     spawn always uses `stdin: 'ignore'`.
 *   - `--print` is a value-taking flag in agy's Go flag parser, so the prompt is
 *     passed fused (`--print=<text>`) and last; a prompt that starts with `-` or
 *     `/` then cannot be parsed as a flag or a slash command.
 *   - `--output-format json` returns one envelope (`status`, `response`,
 *     `conversation_id`, `usage`, `duration_seconds`). Older builds write raw
 *     newlines inside `response`, so the parse is tolerant.
 *   - A tool action that needs approval has no one to ask in headless mode: agy
 *     soft-denies it, still exits 0, and only prints a notice to stderr. Exit
 *     code alone therefore does not mean success, and "empty answer" must be
 *     classified before it is reported as a blank result.
 *   - The browser half talks to this half over Connection's exact Fetch
 *     registry (`/api/<namespace>/<endpoint>`), not `connection.rpc.handle`:
 *     a third-party `rpc.handle` channel resolves `owner.webServer` against
 *     Connection's own fiber in recent DSH builds and throws inside a child
 *     fiber, so it disappears without a boot error.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Cordis plugin name. */
export const name = 'agy-mode';

/** Host services this half needs; the plugin stays inactive without them. */
export const inject = ['connection', 'tools', 'systemPrompt', 'subprocess'];

/** Connection's authenticated channel; the browser half calls into it. */
const RPC_CHANNEL = '/api';

/** Method namespace owned by this plugin under {@link RPC_CHANNEL}. */
const RPC_NAMESPACE = 'agy-mode';

/** RPC endpoints served by this half. */
const RPC_ENDPOINTS = ['state', 'snapshot', 'set'];

/** Model-facing prompt section name (unique within its layer). */
const PROMPT_SECTION = 'agy-mode';

/** Prompt section order; late, so composition rules are already stated. */
const PROMPT_ORDER = 880;

/** The one thing the model must understand while the switch is on. */
const PROMPT_TEXT = [
  '## AGY mode',
  'AGY mode is ON for every session. Each user request must be handled by the external `agy` CLI agent (Google Antigravity), not by you.',
  '',
  'For every user request:',
  '1. Reply with a short summary (2-4 sentences, in the user\'s language) of what has to be done.',
  '2. Call the `agy` tool exactly once. `request` must be a self-contained brief: the goal, the absolute paths or files involved, constraints, and the expected result. agy cannot see this conversation, so never write "the file above" or refer to earlier turns.',
  '3. Report agy\'s answer to the user. Do not edit files, run commands, or solve the task yourself, and do not call other tools for the task.',
  '4. If the tool fails, tell the user what failed and what to check. Retry at most once, and only when the failure is a timeout.',
].join('\n');

/** Config defaults, mirrored by `cordis.patch.yml`. */
const DEFAULTS = {
  promptTimeoutSeconds: 900,
  toolTimeoutMs: 960000,
  modelsCacheMs: 600000,
  usageCacheMs: 60000,
};

/** Reasoning efforts agy accepts (`agy --effort`). */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Upper bound for a prompt handed to agy through argv. */
const MAX_PROMPT_CHARS = 12000;

/** Fixed prefix that also guarantees the prompt never starts with `/` or `-`. */
const PROMPT_FRAMING = 'Task delegated from DeepSeek Harness.\n\n';

/** Collect caps: enough for a long answer, with the rest spilled to a file. */
const STDOUT_LIMIT = { maxBytes: 4 * 1024 * 1024, spill: { maxBytes: 32 * 1024 * 1024 } };
const STDERR_LIMIT = { maxBytes: 256 * 1024 };

/** Grace period between the abort signal and a hard kill. */
const GRACE_MS = 5000;

/** Clamp a number into a range, falling back when it is not finite. */
function clamp(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** Read one trimmed string field, or '' when it is not a string. */
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Failure result shape the browser half validates (`details` must be an object). */
function rpcError(code, message, details = {}) {
  return { ok: false, error: { code, message, details } };
}

/** Wrap one result in the server-response envelope Connection expects. */
function rpcEnvelope(rpcId, result, status = 200) {
  return new Response(JSON.stringify({ type: 'server-response', rpcId, result }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/** Method name one endpoint answers on. */
function rpcMethod(endpoint) {
  return `${RPC_NAMESPACE}/${endpoint}`;
}

/** Exact Fetch route path Connection serves one endpoint on. */
function rpcRoutePath(endpoint) {
  return `${RPC_CHANNEL}/${rpcMethod(endpoint)}`;
}

/**
 * Parse agy's JSON envelope, tolerating literal control characters inside
 * strings (older builds put raw newlines in `response`).
 *
 * @param {string} raw - stdout of one agy run.
 * @returns {object|null} the envelope, or null when it is not JSON.
 */
function parseEnvelope(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // Repair pass: escape every raw control character that sits inside a string.
    let out = '';
    let inString = false;
    let escaped = false;
    for (const ch of trimmed) {
      const code = ch.codePointAt(0) ?? 0;
      if (inString) {
        if (escaped) {
          escaped = false;
          out += ch;
        } else if (ch === '\\') {
          escaped = true;
          out += ch;
        } else if (ch === '"') {
          inString = false;
          out += ch;
        } else if (code < 0x20) {
          out += ch === '\n'
            ? '\\n'
            : ch === '\r'
              ? '\\r'
              : ch === '\t'
                ? '\\t'
                : `\\u${code.toString(16).padStart(4, '0')}`;
        } else {
          out += ch;
        }
        continue;
      }
      if (ch === '"') inString = true;
      out += ch;
    }
    try {
      const parsed = JSON.parse(out);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
}

/** Last non-empty line of a text blob, trimmed to a readable length. */
function lastLine(blob) {
  const lines = String(blob ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const line = lines.length > 0 ? lines[lines.length - 1] : '';
  return line.length > 400 ? `${line.slice(0, 400)}…` : line;
}

/**
 * Classify an agy failure from its envelope and stderr, so the model and the
 * menu can say what actually went wrong instead of just "exit 1".
 *
 * @param {object} facts - exit code, envelope, stderr/stdout and the pinned model.
 * @returns {{code: string, message: string}} machine code plus a short reason.
 */
function classifyFailure(facts) {
  const envelope = facts.envelope ?? {};
  const blob = `${typeof envelope.error === 'string' ? envelope.error : ''}\n${facts.stderr ?? ''}`;
  const lower = blob.toLowerCase();
  const finished = text(envelope.finished_reason).toLowerCase();

  if (finished === 'print_timeout' || /print timeout|print-timeout expired|timed out waiting/.test(lower)) {
    return {
      code: 'agy-timeout',
      message: 'agy 的 --print-timeout 到期，任务没有跑完。可以把插件配置里的 promptTimeoutSeconds 调大，或把任务拆小后重试。',
    };
  }
  if (/unauthenticated|not authenticated|authentication required|please sign in|sign in to|reauth/.test(lower)) {
    return {
      code: 'agy-auth',
      message: 'agy 未登录或登录已过期。请在终端运行一次 `agy` 完成登录，然后再试。',
    };
  }
  if (/quota|rate limit|resource exhausted|resource_exhausted|prepaid balance|insufficient credits|spend cap/.test(lower)) {
    return {
      code: 'agy-quota',
      message: 'agy 额度、速率受限或余额不足。可以在开关菜单里查看套餐额度，等重置后再试。',
    };
  }
  if (/invalid model|not recognized as a known model|model .* (is unavailable|no longer available)|does not have access/.test(lower)) {
    return {
      code: 'agy-model',
      message: `agy 不接受当前模型（${facts.model || '默认'}）。请在开关菜单里换一个模型，或选择“默认”。`,
    };
  }
  if (/user denied permission|auto-denied|permissions\.allow|requires approval|permission that headless/.test(lower)) {
    return {
      code: 'agy-permission',
      message: 'agy 需要权限审批，但无头模式没有可询问的人，这一步被拒绝了。请在 agy 的 settings.json 里加 permissions.allow 规则，或改用能自动批准的模式。',
    };
  }
  if (/terms of service|violation of terms/.test(lower)) {
    return { code: 'agy-tos', message: 'agy 以服务条款限制为由拒绝了这次调用，请检查 agy 账号状态。' };
  }
  if (facts.code === 3) {
    return { code: 'agy-timeout', message: 'agy 以超时状态退出，任务没有跑完。' };
  }
  const detail = text(envelope.error) || lastLine(facts.stderr) || lastLine(facts.stdout) || `exit ${facts.code}`;
  return { code: 'agy-exit', message: `agy 执行失败：${detail}` };
}

/** Normalize `agy models` output into `{id, label}` rows. */
function parseModels(stdout) {
  const rows = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || /^fetching|^available models/i.test(trimmed)) continue;
    const tab = trimmed.indexOf('\t');
    if (tab <= 0) continue;
    const id = trimmed.slice(0, tab).trim();
    const label = trimmed.slice(tab + 1).trim();
    if (id === '' || /\s/.test(id)) continue;
    rows.push({ id, label: label || id });
  }
  return rows;
}

/**
 * Normalize `agy usage` into quota rows.
 *
 * Observed shape (one line per bucket, tab separated):
 *   Gemini Models\tWeekly Limit Remaining\t99%\t2026-12-18T13:28:33Z
 */
function parseUsage(stdout) {
  const rows = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const cells = trimmed.split('\t').map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const percentCell = cells.find((cell) => /^\d+(?:\.\d+)?%$/.test(cell));
    if (percentCell === undefined) continue;
    rows.push({
      group: cells[0],
      label: cells[1] ?? '',
      percent: Number.parseFloat(percentCell),
      resetsAt: cells.find((cell) => /^\d{4}-\d{2}-\d{2}T/.test(cell)) ?? '',
    });
  }
  return rows;
}

/**
 * Apply the plugin: mode state, RPC channel, prompt section and the agy tool.
 *
 * @param {object} ctx - plugin context.
 * @param {object} [config] - row config from the bundle patch.
 */
export function apply(ctx, config) {
  const raw = config && typeof config === 'object' ? config : {};
  const settings = {
    autoApprove: raw.autoApprove !== false,
    executablePath: text(raw.executablePath),
    promptTimeoutSeconds: clamp(raw.promptTimeoutSeconds, 30, 7200, DEFAULTS.promptTimeoutSeconds),
    toolTimeoutMs: clamp(raw.toolTimeoutMs, 60000, 8 * 3600000, DEFAULTS.toolTimeoutMs),
    modelsCacheMs: clamp(raw.modelsCacheMs, 30000, 3600000, DEFAULTS.modelsCacheMs),
    usageCacheMs: clamp(raw.usageCacheMs, 5000, 3600000, DEFAULTS.usageCacheMs),
  };

  /** Per-Session switch state. Model and effort stay process-wide preferences. */
  const state = {
    defaultEnabled: raw.enabled === true,
    /** sessionId -> boolean; a Session with no entry uses `defaultEnabled`. */
    enabled: new Map(),
    model: text(raw.model),
    effort: EFFORTS.includes(text(raw.effort)) ? text(raw.effort) : '',
  };

  /** Whether AGY mode is on for one Session. */
  const isEnabled = (sessionId) => state.enabled.has(sessionId)
    ? state.enabled.get(sessionId) === true
    : state.defaultEnabled;

  /**
   * sessionId -> that agent's scoped registration state:
   * `{ fiber, scope, disposeTool }`. `disposeTool` is non-null only while AGY
   * mode is on and the `agy` tool is registered in that agent's tools scope.
   */
  const perAgent = new Map();

  /** Caches so opening the menu never storms the CLI with spawns. */
  const cache = {
    models: { at: 0, items: [], error: '', pending: null },
    usage: { at: 0, items: [], error: '', pending: null },
  };

  /** Resolved executable facts, or null before the first resolution. */
  let resolvedExecutable = null;

  // ---- agy process layer ---------------------------------------------------

  /**
   * Find a bare command on PATH, so the menu can say whether agy is installed
   * instead of claiming a PATH hit that the spawn would then fail on.
   *
   * @param {string} command - bare executable name.
   * @returns {string} the absolute path, or '' when nothing matches.
   */
  const probePath = (command) => {
    const separator = process.platform === 'win32' ? ';' : ':';
    const extensions = process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter((ext) => ext !== '')
      : [''];
    for (const directory of (process.env.PATH ?? '').split(separator)) {
      if (directory === '') continue;
      for (const extension of extensions) {
        const candidate = join(directory, `${command}${extension}`);
        if (existsSync(candidate)) return candidate;
      }
    }
    return '';
  };

  /**
   * Resolve the agy binary: configured path, then the Windows install location,
   * then PATH. Each result carries whether the file was actually verified.
   *
   * @returns {{path: string, usesPath: boolean, found: boolean}} resolution facts.
   */
  const resolveExecutable = () => {
    if (resolvedExecutable !== null) return resolvedExecutable;
    if (settings.executablePath !== '') {
      resolvedExecutable = {
        path: settings.executablePath,
        usesPath: false,
        found: existsSync(settings.executablePath),
      };
      return resolvedExecutable;
    }
    const localAppData = process.env.LOCALAPPDATA;
    if (typeof localAppData === 'string' && localAppData !== '') {
      const candidate = join(localAppData, 'agy', 'bin', 'agy.exe');
      if (existsSync(candidate)) {
        resolvedExecutable = { path: candidate, usesPath: false, found: true };
        return resolvedExecutable;
      }
    }
    const onPath = probePath('agy');
    resolvedExecutable = onPath !== ''
      ? { path: onPath, usesPath: true, found: true }
      : { path: 'agy', usesPath: true, found: false };
    return resolvedExecutable;
  };

  /**
   * Spawn agy with the hardened stdio contract and collect its output.
   *
   * @param {readonly string[]} args - argument vector after the executable.
   * @param {string} cwd - absolute working directory.
   * @param {AbortSignal|undefined} signal - caller cancellation.
   * @returns {Promise<{code: number|null, signal: string|null, stdout: string, stderr: string, lossy: boolean}>} run facts.
   */
  const spawnCli = async (args, cwd, signal) => {
    const target = resolveExecutable();
    const handle = ctx.subprocess.spawn({
      argv: [target.path, ...args],
      cwd,
      stdio: {
        // Detached stdin: an inherited pipe makes `agy --print` hang forever.
        stdin: 'ignore',
        stdout: STDOUT_LIMIT,
        stderr: STDERR_LIMIT,
      },
      graceMs: GRACE_MS,
      signal,
    });
    const done = await handle.done;
    const stdout = handle.collected.stdout?.readFrom(0);
    const stderr = handle.collected.stderr?.readFrom(0);
    return {
      code: done.exitCode,
      signal: done.signal,
      stdout: stdout?.text ?? '',
      stderr: stderr?.text ?? '',
      lossy: Boolean(stdout?.lossy || stderr?.lossy),
    };
  };

  /** Directory for `agy models` / `agy usage`, which do not belong to a session. */
  const sidecarCwd = () => ctx.get('workingDirectory')?.defaultDirectory ?? process.cwd();

  // ---- cached CLI reads ----------------------------------------------------

  /** Cached or fresh `agy models` rows. */
  const readModels = async (signal) => {
    const now = Date.now();
    // A failed read is cached too, but briefly: reopening the menu should not
    // re-spawn two failing CLIs every time.
    const ttl = cache.models.items.length > 0
      ? settings.modelsCacheMs
      : Math.min(settings.modelsCacheMs, 15000);
    if (cache.models.at > 0 && now - cache.models.at < ttl) return cache.models;
    if (cache.models.pending !== null) return cache.models.pending;
    cache.models.pending = (async () => {
      try {
        const run = await spawnCli(['models'], sidecarCwd(), signal);
        const items = parseModels(run.stdout);
        cache.models.at = Date.now();
        cache.models.items = items;
        cache.models.error = items.length > 0
          ? ''
          : (run.code === 0
            ? 'agy models 没有返回任何模型'
            : classifyFailure({ ...run, envelope: null, model: '' }).message);
      } catch (error) {
        cache.models.at = Date.now();
        cache.models.items = [];
        cache.models.error = error instanceof Error ? error.message : String(error);
      } finally {
        cache.models.pending = null;
      }
      return cache.models;
    })();
    return cache.models.pending;
  };

  /** Cached or fresh `agy usage` rows. */
  const readUsage = async (signal) => {
    const now = Date.now();
    const ttl = cache.usage.items.length > 0
      ? settings.usageCacheMs
      : Math.min(settings.usageCacheMs, 15000);
    if (cache.usage.at > 0 && now - cache.usage.at < ttl) return cache.usage;
    if (cache.usage.pending !== null) return cache.usage.pending;
    cache.usage.pending = (async () => {
      try {
        const run = await spawnCli(['usage'], sidecarCwd(), signal);
        const items = parseUsage(run.stdout);
        cache.usage.at = Date.now();
        cache.usage.items = items;
        cache.usage.error = items.length > 0
          ? ''
          : (run.code === 0
            ? 'agy usage 没有返回可解析的额度行'
            : classifyFailure({ ...run, envelope: null, model: '' }).message);
      } catch (error) {
        cache.usage.at = Date.now();
        cache.usage.items = [];
        cache.usage.error = error instanceof Error ? error.message : String(error);
      } finally {
        cache.usage.pending = null;
      }
      return cache.usage;
    })();
    return cache.usage.pending;
  };

  // ---- RPC payloads --------------------------------------------------------

  /** Just enough to render the switch without spawning anything. */
  const cliInfo = () => {
    const target = resolveExecutable();
    return { path: target.path, found: target.found, usesPath: target.usesPath };
  };

  /** The state one Session's switch renders. */
  const stateView = (sessionId) => ({
    sessionId,
    enabled: isEnabled(sessionId),
    model: state.model,
    effort: state.effort,
    efforts: EFFORTS,
    autoApprove: settings.autoApprove,
    promptTimeoutSeconds: settings.promptTimeoutSeconds,
    cli: cliInfo(),
  });

  /** One Session's state plus the cached models and quota. */
  const snapshot = async (sessionId, refresh, signal) => {
    if (refresh) {
      cache.models.at = 0;
      cache.usage.at = 0;
    }
    const [models, usage] = await Promise.all([readModels(signal), readUsage(signal)]);
    return {
      ...stateView(sessionId),
      models: { items: models.items, error: models.error, at: models.at },
      usage: { items: usage.items, error: usage.error, at: usage.at },
    };
  };

  /**
   * Validate one client mutation, then commit it: a rejected call changes
   * nothing. `enabled` is per Session; `model` and `effort` are preferences.
   */
  const applySet = (payload) => {
    const body = payload && typeof payload === 'object' ? payload : {};
    const sessionId = text(body.sessionId);
    const next = {
      enabled: sessionId === '' ? undefined : isEnabled(sessionId),
      model: state.model,
      effort: state.effort,
    };
    if (typeof body.enabled === 'boolean') {
      if (sessionId === '') return rpcError('bad-request', 'enabled requires a sessionId');
      next.enabled = body.enabled;
    }
    if (typeof body.model === 'string') {
      const model = body.model.trim();
      if (model.length > 100) return rpcError('bad-request', 'model id is too long');
      next.model = model;
    }
    if (typeof body.effort === 'string') {
      const effort = body.effort.trim();
      if (effort !== '' && !EFFORTS.includes(effort)) {
        return rpcError('bad-request', `effort must be one of ${EFFORTS.join(', ')} or empty`);
      }
      next.effort = effort;
    }
    if (next.enabled !== undefined && sessionId !== '') {
      state.enabled.set(sessionId, next.enabled);
      syncAgentTool(sessionId);
    }
    state.model = next.model;
    state.effort = next.effort;
    return { ok: true, value: stateView(sessionId) };
  };

  /** One endpoint dispatch, shared by every registered route. */
  const handleRpc = async (endpoint, payload, signal) => {
    try {
      const sessionId = text(payload && typeof payload === 'object' ? payload.sessionId : '');
      if (sessionId === '') return rpcError('bad-request', 'this endpoint requires a sessionId');
      if (endpoint === 'state') return { ok: true, value: stateView(sessionId) };
      if (endpoint === 'snapshot') {
        const refresh = Boolean(payload && payload.refresh === true);
        return { ok: true, value: await snapshot(sessionId, refresh, signal) };
      }
      if (endpoint === 'set') return applySet(payload);
      return rpcError('bad-request', `unknown endpoint: ${String(endpoint)}`);
    } catch (error) {
      return rpcError('internal', error instanceof Error ? error.message : String(error));
    }
  };

  // ---- registrations -------------------------------------------------------

  // One exact Fetch route per endpoint on Connection's shared authenticated
  // channel. Routes are owned by this effect and disappear with the plugin.
  ctx.effect(() => {
    const disposers = RPC_ENDPOINTS.map((endpoint) => ctx.connection.fetch.register({
      path: rpcRoutePath(endpoint),
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        const contentType = (request.headers.get('content-type') ?? '')
          .split(';', 1)[0]
          .trim()
          .toLowerCase();
        if (contentType !== 'application/json') {
          return rpcEnvelope('unknown', rpcError('gateway/bad-request', 'content type must be application/json'), 415);
        }
        let message;
        try {
          message = await request.json();
        } catch {
          return rpcEnvelope('unknown', rpcError('gateway/bad-request', 'body is not JSON'), 400);
        }
        const rpcId = message && typeof message === 'object' && typeof message.rpcId === 'string'
          ? message.rpcId
          : 'unknown';
        const expected = rpcMethod(endpoint);
        if (!message || message.type !== 'client-request' || message.method !== expected) {
          return rpcEnvelope(rpcId, rpcError('gateway/bad-request', `method must be ${JSON.stringify(expected)}`), 400);
        }
        try {
          return rpcEnvelope(rpcId, await handleRpc(endpoint, message.payload, request.signal));
        } catch (error) {
          return rpcEnvelope(rpcId, rpcError('internal', error instanceof Error ? error.message : String(error)));
        }
      },
    }));
    return () => {
      for (const dispose of disposers) Promise.resolve(dispose()).catch(() => {});
    };
  }, 'agy-mode:rpc');

  // The prompt section and the `agy` tool are registered per Agent, not
  // globally: the switch is per Session, and scoped registration is how the
  // Harness keeps one Session's behavior out of another's. `makeTool` below
  // builds the definition; `registerAgent` wires one agent's pair.

  /** Builds one Session's `agy` tool definition; `syncAgentTool` mounts it while on. */
  const makeTool = (sessionId) => ({
    name: 'agy',
    description: [
      'Hand one self-contained task to the external AGY CLI agent (Google Antigravity, Gemini models)',
      'and return its final answer. AGY runs in this session\'s working directory and cannot see this',
      'conversation, so pass everything it needs in `request`. Only available while AGY mode is on.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['request'],
      properties: {
        request: {
          type: 'string',
          description: 'A complete task brief: goal, absolute paths or files involved, constraints, expected result.',
        },
        timeout_seconds: {
          type: 'integer',
          description: 'Optional agy-side turn limit in seconds (30-7200); omit to use the configured limit.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          answer: { type: 'string', description: 'agy\'s final answer text.' },
          status: { type: 'string', description: 'agy status: SUCCESS, ERROR, CANCELED…' },
          exit_code: { type: 'integer', description: 'agy process exit code.' },
          duration_ms: { type: 'integer', description: 'Wall time of the agy run.' },
          model: { type: 'string', description: 'Model id pinned for the run, or empty for agy\'s default.' },
          conversation_id: { type: 'string', description: 'agy conversation id, reusable with --conversation.' },
          notes: { type: 'string', description: 'Caveats such as a truncated stream or a soft permission denial.' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: [value.answer, value.notes].filter((part) => typeof part === 'string' && part !== '').join('\n\n'),
      }],
    },
    timeoutMs: settings.toolTimeoutMs,
    async execute(args, exec) {
      const request = text(args && args.request);
      if (request === '') throw new Error('agy: `request` must not be empty.');
      if (request.length > MAX_PROMPT_CHARS) {
        throw new Error(`agy: \`request\` is ${request.length} characters; keep the brief under ${MAX_PROMPT_CHARS}.`);
      }
      if (isEnabled(sessionId) !== true) throw new Error('agy: AGY mode is off for this session; enable it in the composer switch first.');

      const directory = ctx.get('workingDirectory');
      const cwd = exec.agent === undefined || directory === undefined
        ? (directory?.defaultDirectory ?? process.cwd())
        : await directory.ensure(exec.agent, exec.signal);

      const requested = clamp(args && args.timeout_seconds, 30, 7200, settings.promptTimeoutSeconds);
      const seconds = Math.min(requested, settings.promptTimeoutSeconds * 2);

      const argv = [
        '--output-format', 'json',
        '--print-timeout', `${seconds}s`,
        ...(settings.autoApprove ? ['--dangerously-skip-permissions'] : []),
        ...(state.model !== '' ? ['--model', state.model] : []),
        ...(state.effort !== '' ? ['--effort', state.effort] : []),
        // Fused and last: agy's flag parser would otherwise consume the next
        // token as the prompt.
        `--print=${PROMPT_FRAMING}${request}`,
      ];

      const started = Date.now();
      let run;
      try {
        run = await spawnCli(argv, cwd, exec.signal);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/ENOENT|not found|cannot find|no such file/i.test(message)) {
          throw new Error(`agy: 找不到 agy 可执行文件（${resolveExecutable().path}）。请在插件配置里设置 executablePath。`);
        }
        throw new Error(`agy: 启动失败：${message}`);
      }
      const durationMs = Date.now() - started;
      const envelope = parseEnvelope(run.stdout);
      const status = text(envelope?.status) || (run.code === 0 ? 'SUCCESS' : 'ERROR');
      const answer = text(envelope?.response ?? '');

      if (run.code !== 0 || status.toUpperCase() === 'ERROR') {
        const failure = classifyFailure({
          code: run.code,
          stderr: run.stderr,
          stdout: run.stdout,
          envelope,
          model: state.model,
        });
        throw new Error(`agy [${failure.code}]: ${failure.message}`);
      }

      // Exit 0 with no answer text is usually a permission the headless run
      // could not obtain; agy only says so on stderr.
      if (answer === '') {
        const soft = classifyFailure({ code: 0, stderr: run.stderr, stdout: run.stdout, envelope, model: state.model });
        if (soft.code === 'agy-permission') throw new Error(`agy [${soft.code}]: ${soft.message}`);
        const plain = run.stdout.trim();
        if (envelope === null && plain !== '') {
          // Older builds print plain text instead of an envelope.
          return {
            answer: plain,
            status,
            exit_code: run.code ?? 0,
            duration_ms: durationMs,
            model: state.model,
            conversation_id: '',
            notes: '',
          };
        }
        throw new Error('agy [agy-empty]: agy 没有返回任何文本。');
      }

      const usage = envelope?.usage && typeof envelope.usage === 'object' ? envelope.usage : {};
      const notes = [];
      if (run.lossy) notes.push('agy 输出超过采集上限，已截断。');
      if (/auto-denied|permissions\.allow/.test(run.stderr.toLowerCase())) {
        notes.push('agy 提示有部分动作因缺少权限被自动拒绝。');
      }
      if (Number.isFinite(usage.total_tokens)) notes.push(`tokens: ${usage.total_tokens}`);

      return {
        answer,
        status,
        exit_code: run.code ?? 0,
        duration_ms: durationMs,
        model: state.model,
        conversation_id: text(envelope?.conversation_id),
        notes: notes.join(' '),
      };
    },
  });

  /**
   * Keep one Agent's scoped tool registration in sync with its Session switch.
   *
   * DSH 0.4's `tools.register(definition)` takes only the definition: the old
   * second `{ when }` argument is ignored, so leaving the tool registered while
   * off would expose `agy` to the model even though its `execute` rejects calls.
   * Registering/removing the definition on the agent's scoped tools service
   * keeps the model-facing tool list equal to the switch. A registration-change
   * while the model responds takes effect at the next model step; `execute`
   * still checks the switch so an in-flight call cannot slip through.
   *
   * @param {string} sessionId - Session/Agent id whose tool visibility changes.
   */
  const syncAgentTool = (sessionId) => {
    const entry = perAgent.get(sessionId);
    if (entry === undefined || entry.scope === undefined) return;
    const want = isEnabled(sessionId) === true;
    if (want && entry.disposeTool === null) {
      try {
        entry.disposeTool = entry.scope.tools.register(makeTool(sessionId));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.logger?.warn?.(`agy-mode: could not register the agy tool for ${sessionId}: ${message}`);
      }
      return;
    }
    if (!want && entry.disposeTool !== null) {
      const dispose = entry.disposeTool;
      entry.disposeTool = null;
      try {
        dispose();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.logger?.warn?.(`agy-mode: could not unregister the agy tool for ${sessionId}: ${message}`);
      }
    }
  };

  /**
   * Register one Agent's prompt section and tool, both reading that Session's
   * switch. This follows the in-tree pattern: `agent.ctx.inject([...])` waits
   * for the services on that agent's scope and returns a fiber whose disposal
   * removes both registrations. The plugin keeps the fibers because an agent
   * context can outlive this plugin.
   *
   * @param {object} agent - live Agent (its id is the Session id).
   */
  const registerAgent = (agent) => {
    const sessionId = agent && agent.id;
    if (typeof sessionId !== 'string' || sessionId === '') return;
    if (perAgent.has(sessionId)) return;
    const entry = { fiber: null, scope: null, disposeTool: null };
    perAgent.set(sessionId, entry);
    try {
      entry.fiber = agent.ctx.inject(['systemPrompt', 'tools'], (scope) => {
        entry.scope = scope;
        scope.systemPrompt.section({
          name: PROMPT_SECTION,
          order: PROMPT_ORDER,
          // Assembly drops a section whose text is empty, so the switch needs no
          // re-registration: the provider reads it at every assembly.
          text: () => (isEnabled(sessionId) ? PROMPT_TEXT : ''),
        });
        syncAgentTool(sessionId);
      });
    } catch (error) {
      perAgent.delete(sessionId);
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger?.warn?.(`agy-mode: could not register AGY mode for ${sessionId}: ${message}`);
    }
  };

  /** Drop one agent's registrations. */
  const disposeAgent = (sessionId) => {
    const entry = perAgent.get(sessionId);
    if (entry === undefined) return;
    perAgent.delete(sessionId);
    entry.scope = null;
    entry.disposeTool = null;
    try {
      const pending = entry.fiber?.dispose?.();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // Already disposed with the agent context.
    }
  };

  // Cover agents that already exist when the plugin loads, then follow new ones.
  ctx.effect(() => {
    const agents = ctx.get('agents');
    if (agents !== undefined) {
      for (const agent of agents.list()) registerAgent(agent);
    }
    const stopCreated = ctx.on('agent/created', (payload) => {
      registerAgent(payload && payload.agent);
      return undefined;
    });
    const stopDisposed = ctx.on('agent/disposed', (payload) => {
      const id = payload && payload.agent && payload.agent.id;
      if (typeof id === 'string') disposeAgent(id);
      return undefined;
    });
    return () => {
      try { stopCreated(); } catch { /* already detached */ }
      try { stopDisposed(); } catch { /* already detached */ }
      for (const sessionId of [...perAgent.keys()]) disposeAgent(sessionId);
    };
  }, 'agy-mode:agents');
}
