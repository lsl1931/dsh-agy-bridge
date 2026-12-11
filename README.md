# dsh-agy-mode

AGY mode for DeepSeek Harness: one switch in the composer that hands each
request to the local `agy` CLI (Google Antigravity) instead of answering it in
DSH.

## What it does

The switch sits at the left of the composer tool row, immediately after the
permission chip (`完全权限` / `Full access`). It has two parts:

- **the switch itself** (a terminal glyph, the label `AGY` and a small on/off
  track) — clicking it turns AGY mode on or off;
- **the caret** — opens a panel with the mode switch, the agy model, the
  reasoning effort and the plan's weekly quota.

When AGY mode is **on**, every request goes through the external CLI:

1. DSH summarizes your request into a 2–4 sentence brief;
2. it calls the `agy` tool once with a self-contained task brief;
3. `agy --print=<brief>` runs in the current session's working directory and
   the answer comes back into the conversation.

When AGY mode is **off**, the `agy` tool is not even in the model's tool schema
and DSH answers by itself, exactly as before.

The switch is **per Session**: turning it on in one conversation leaves every
other conversation on normal DSH behavior, and `agy` runs in *that* session's
current working directory. The state lives in memory, so a restart returns each
session to the configured default (`off`).

## The panel

| Row | What it does |
|---|---|
| **Call the AGY CLI** | The same mode switch, with a one-line explanation. |
| **Model** | `agy models`, plus “Default (agy decides)”. The chosen id is passed as `--model`. |
| **Reasoning effort** | `--effort` values (`low`…`max`), or default. Several models already carry a strength suffix in their id, so use whichever surface matches the model you picked. |
| **Plan quota** | `agy usage` as a progress bar of what is left, its percentage, and the reset time; refreshed on open with a manual refresh button. |

The footer shows the resolved `agy` path and reminds you that each turn spends
agy-side quota.

## Requirements

- `agy` installed and signed in (`agy -p "hi"` must answer in a terminal).
  On Windows the plugin looks at `%LOCALAPPDATA%\agy\bin\agy.exe` first, then
  falls back to `agy` on `PATH`.
- Verified against **agy 1.5.29** on Windows and against the DSH Desktop web
  surface.

## Configuration

In the profile's patch layer (`cordis.patch.yml`):

```yaml
- id: agy-mode
  name: 'dsh-agy-mode'
  config:
    enabled: false                # default switch state for a session with none of its own
    model: ''                     # '' = agy's default model
    effort: ''                    # '' | low | medium | high | xhigh | max
    autoApprove: true             # pass --dangerously-skip-permissions
    executablePath: ''            # absolute path; '' = auto-detect
    promptTimeoutSeconds: 900     # agy-side --print-timeout
    toolTimeoutMs: 960000         # hard cap for the whole tool call
```

`autoApprove: false` keeps agy's own permission mode. In headless mode a tool
that needs approval has nobody to ask, so agy soft-denies it and still exits 0;
the plugin detects that notice on stderr and reports it instead of pretending
the task succeeded.

## Install

From this directory:

```bash
dsh plugin --profile desktop add .
```

or use the manager: **Plugins → Add plugin**, pick this folder, then reload the
page so the browser picks up the client bundle.

## How it is built (and why)

| Half | File | Role |
|---|---|---|
| Host | [`index.js`](index.js) | Mode state, prompt section, the `agy` tool, `agy models`/`agy usage` caches, RPC routes |
| Client | [`client.js`](client.js) | The composer switch, its panel, bilingual copy |

The browser half talks to the host half over Connection's authenticated
`/api` Fetch registry (`/api/agy-mode/state|snapshot|set`) with the standard
client-request/server-response envelope. The host registers the prompt section
and the `agy` tool **on each Agent's own context** (`agent.ctx.inject`), so one
Session's switch never changes another Session's prompt or tool list, and the
tool runs agy in that Session's working directory
(`ctx.workingDirectory.ensure(agent)`). It deliberately does **not** use
`connection.rpc.handle`: in recent DSH builds a third-party `rpc.handle`
channel resolves `owner.webServer` against Connection's own fiber and throws
inside a child fiber, so the channel disappears without a boot error. The
slot/RPC/packaging contract follows the community plugin
[`dsh-minimax-quota`](https://github.com/boldandigital/dsh-minimax-quota).

`agy` itself is driven with the conventions the community wrappers converged on:

- stdin is always detached (`stdin: 'ignore'`) — an inherited pipe makes
  `agy --print` hang, and `--print-timeout` does not bound that hang;
- the prompt is fused and last (`--print=<prompt>`), so a brief that starts with
  `-` or `/` cannot be parsed as a flag or a slash command;
- `--output-format json` is parsed tolerantly (older builds emit raw newlines
  inside `response`), and the envelope's `status`/`error`/`finished_reason`
  decide success instead of the exit code alone.

Background reading: [antigravity-cli#76](https://github.com/google-antigravity/antigravity-cli/issues/76)
(non-TTY stdout), [agy headless docs](https://antigravity.google/docs/cli/headless),
[`agy-mcp`](https://github.com/Boulea7/agy-mcp),
[`antigravity-for-claude-code`](https://github.com/yuting0624/antigravity-for-claude-code).

## Limitations

- The switch is global and in-memory: a restart returns to the configured
  default (off).
- One request per tool call; there is no live streaming of agy's tokens into
  the chat, and no `--continue` threading between turns yet.
- The brief travels in argv; the plugin caps it at 12,000 characters.
- The model list and quota come from the CLI's text output, so a future agy
  output change would need a parser update.
