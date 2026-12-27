/**
 * Headless smoke test for the host half.
 *
 * Runs `apply()` against a stub Cordis context that keeps the real process
 * layer: the same argv, the same detached stdin, the same JSON envelope. It
 * therefore exercises the parts that can only break against the real CLI:
 *
 *   - the RPC envelope and the `state` / `set` / `snapshot` endpoints;
 *   - per-Session isolation: two agents, one switch each;
 *   - per-agent registration: each agent gets its own prompt section, and its
 *     `agy` tool is registered/unregistered as that Session's switch changes
 *     (DSH 0.4's `tools.register(tool)` takes no `{ when }` argument);
 *   - `agy --print=<brief>` (fused, last), the envelope parse and the answer;
 *   - `agy models` and `agy usage` parsing.
 *
 * It spends a little agy quota (one short prompt, plus models and usage), so run
 * it deliberately: `node test/host-smoke.mjs`.
 */

import { spawn as spawnChild } from 'node:child_process';
import { apply } from '../index.js';

/** Routes registered through `ctx.connection.fetch`. */
const routes = new Map();

/** Per-agent prompt sections, keyed by session id. */
const sections = new Map();

/** Per-agent registered tool definitions, keyed by session id. */
const tools = new Map();

/** Minimal subprocess provider that keeps provider semantics for one process. */
function makeSubprocess() {
  return {
    spawn(spec) {
      const child = spawnChild(spec.argv[0], spec.argv.slice(1), {
        cwd: spec.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      const done = new Promise((resolve) => {
        child.on('close', (code, signal) => resolve({ exitCode: code, signal }));
        child.on('error', () => resolve({ exitCode: -1, signal: null }));
      });
      return {
        stdin: undefined,
        stdout: undefined,
        stderr: undefined,
        control: undefined,
        collected: {
          stdout: { readFrom: () => ({ text: stdout, nextOffset: stdout.length, lossy: false }) },
          stderr: { readFrom: () => ({ text: stderr, nextOffset: stderr.length, lossy: false }) },
        },
        done,
        terminate() { child.kill(); },
        waitForExit: async () => true,
      };
    },
  };
}

/** One fake Agent, mirroring the parts of `agent.ctx` this plugin registers on. */
function makeAgent(id) {
  const agentCtx = {
    // The plugin uses the in-tree pattern: inject the services on the agent's
    // scope, then register there. The fiber removes everything on dispose.
    inject(_names, callback) {
      const scope = {
        systemPrompt: {
          section(section) {
            sections.set(id, section);
            return () => { sections.delete(id); };
          },
        },
        tools: {
          // DSH 0.4 signature: one tool definition, no second options object.
          // The returned disposer removes exactly this registration.
          register(definition) {
            const registration = { definition };
            tools.set(id, registration);
            return () => { if (tools.get(id) === registration) tools.delete(id); };
          },
        },
      };
      callback(scope);
      return {
        async dispose() {
          sections.delete(id);
          tools.delete(id);
        },
      };
    },
  };
  return { id, ctx: agentCtx };
}

const agents = [makeAgent('session-a'), makeAgent('session-b')];

const ctx = {
  effect(callback) {
    const disposer = callback();
    return typeof disposer === 'function' ? disposer : () => {};
  },
  on() {
    return () => {};
  },
  connection: {
    fetch: {
      register(route) {
        routes.set(route.path, route);
        return async () => {};
      },
    },
  },
  tools: {
    register() {
      throw new Error('the plugin must register tools per agent, not globally');
    },
  },
  systemPrompt: {
    section() {
      throw new Error('the plugin must register sections per agent, not globally');
    },
  },
  agents: {
    list: () => agents,
    get: (id) => agents.find((agent) => agent.id === id),
  },
  subprocess: makeSubprocess(),
  get(name) {
    if (name === 'workingDirectory') {
      return { defaultDirectory: process.cwd(), ensure: async () => process.cwd() };
    }
    if (name === 'agents') return this.agents;
    return undefined;
  },
};

apply(ctx, {});

/** Call one registered endpoint the way the browser half does. */
async function callRpc(endpoint, payload) {
  const route = routes.get(`/api/agy-mode/${endpoint}`);
  if (route === undefined) throw new Error(`route missing for ${endpoint}`);
  const request = new Request(`http://test.local/api/agy-mode/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `r-${endpoint}`,
      method: `agy-mode/${endpoint}`,
      payload,
    }),
  });
  const response = await route.fetch(request);
  const body = await response.json();
  if (body.type !== 'server-response') throw new Error(`bad envelope for ${endpoint}`);
  return body.result;
}

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
};

const A = 'session-a';
const B = 'session-b';

const stateA = await callRpc('state', { sessionId: A });
check('state endpoint answers', stateA.ok === true);
check('mode starts off', stateA.value?.enabled === false);
check('cli resolved', typeof stateA.value?.cli?.path === 'string' && stateA.value.cli.path !== '');
check('agent A has a prompt section', sections.has(A));
check('prompt section empty while off', sections.get(A).text() === '');
check('tool not registered while off', tools.has(A) === false);
check('other session tool not registered while off', tools.has(B) === false);

const on = await callRpc('set', { sessionId: A, enabled: true, effort: 'high' });
check('mode turns on', on.value?.enabled === true);
check('effort stored', on.value?.effort === 'high');
check('section filled while on', sections.get(A).text().includes('AGY mode is ON'));
check('tool registered while on', tools.get(A)?.definition?.name === 'agy');

const stateB0 = await callRpc('state', { sessionId: B });
check('other session stays off', stateB0.value?.enabled === false);
check('other session section still empty', sections.get(B).text() === '');
check('other session tool still not registered', tools.has(B) === false);

const missing = await callRpc('state', null);
check('sessionId is required', missing.ok === false);

const snapshot = await callRpc('snapshot', { sessionId: A, refresh: true });
check('models parsed', (snapshot.value?.models?.items?.length ?? 0) > 0, snapshot.value?.models?.error);
check('usage parsed', (snapshot.value?.usage?.items?.length ?? 0) > 0, snapshot.value?.usage?.error);

const controller = new AbortController();
const aTool = tools.get(A)?.definition;
let result = null;
try {
  result = await aTool.execute(
    { request: 'Reply with exactly: AGY-PLUGIN-OK' },
    { signal: controller.signal, agent: agents[0] },
  );
} catch (error) {
  // Keep running the switch/registration checks below even when the external
  // agy CLI is unavailable or signed out; this failure still fails the suite.
  check('tool call completed', false, error instanceof Error ? error.message : String(error));
}
if (result !== null) {
  check('tool returned an answer', typeof result.answer === 'string' && result.answer.includes('AGY-PLUGIN-OK'));
  check('envelope status success', result.status === 'SUCCESS');
  check('exit code zero', result.exit_code === 0);
}

const off = await callRpc('set', { sessionId: A, enabled: false });
check('mode turns off', off.value?.enabled === false);
check('tool unregistered when off', tools.has(A) === false);

const staleRejected = await aTool.execute(
  { request: 'This must not run after the switch is off.' },
  { signal: controller.signal, agent: agents[0] },
).then(() => false, (error) => /AGY mode is off/.test(String(error?.message)));
check('stale tool definition rejects after switch off', staleRejected);

const again = await callRpc('set', { sessionId: A, enabled: true });
check('tool registers again after re-enable', again.value?.enabled === true && tools.has(A) === true);
const offAgain = await callRpc('set', { sessionId: A, enabled: false });
check('tool unregisters again', offAgain.value?.enabled === false && tools.has(A) === false);

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
