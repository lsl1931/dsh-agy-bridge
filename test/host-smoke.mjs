/**
 * Headless smoke test for the host half.
 *
 * Runs `apply()` against a stub Cordis context that keeps the real process
 * layer: the same argv, the same detached stdin, the same JSON envelope. It
 * therefore exercises the parts that can only break against the real CLI:
 *
 *   - the RPC envelope and the `state` / `set` / `snapshot` endpoints;
 *   - the tool definition's `when` gate;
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

/** Tool definitions registered through `ctx.tools.register`. */
const tools = new Map();

/** Prompt section registered through `ctx.systemPrompt.section`. */
let promptSection;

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

const ctx = {
  effect(callback) {
    const disposer = callback();
    return typeof disposer === 'function' ? disposer : () => {};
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
    register(definition, options) {
      tools.set(definition.name, { definition, options });
      return () => {};
    },
  },
  systemPrompt: {
    section(section) {
      promptSection = section;
      return () => {};
    },
  },
  subprocess: makeSubprocess(),
  get(name) {
    if (name === 'workingDirectory') return { defaultDirectory: process.cwd() };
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

/** Print one labelled step. */
function step(label, value) {
  console.log(`\n=== ${label}`);
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
}

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`);
};

const state0 = await callRpc('state', null);
step('state (initial)', state0);
check('state endpoint answers', state0.ok === true);
check('mode starts off', state0.value?.enabled === false);
check('cli resolved', typeof state0.value?.cli?.path === 'string' && state0.value.cli.path !== '');
check('prompt section empty while off', promptSection.text() === '');
check('tool gated off', tools.get('agy')?.options?.when() === false);

const enabled = await callRpc('set', { enabled: true, model: '', effort: 'high' });
step('set {enabled:true, effort:high}', enabled);
check('mode turns on', enabled.value?.enabled === true);
check('effort stored', enabled.value?.effort === 'high');
check('prompt section filled while on', promptSection.text().includes('AGY mode is ON'));
check('tool gated on', tools.get('agy')?.options?.when() === true);

const snapshot = await callRpc('snapshot', { refresh: true });
step('snapshot', {
  models: snapshot.value?.models,
  usage: snapshot.value?.usage,
});
check('models parsed', (snapshot.value?.models?.items?.length ?? 0) > 0, snapshot.value?.models?.error);
check('usage parsed', (snapshot.value?.usage?.items?.length ?? 0) > 0, snapshot.value?.usage?.error);

const controller = new AbortController();
const started = Date.now();
const result = await tools.get('agy').definition.execute(
  { request: 'Reply with exactly: AGY-PLUGIN-OK' },
  { signal: controller.signal },
);
step('agy tool result', { ...result, duration_ms: Date.now() - started });
check('tool returned an answer', typeof result.answer === 'string' && result.answer.includes('AGY-PLUGIN-OK'));
check('envelope status success', result.status === 'SUCCESS');
check('exit code zero', result.exit_code === 0);

const off = await callRpc('set', { enabled: false });
check('mode turns off', off.value?.enabled === false);

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
