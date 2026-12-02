# paseo-agy-inspector

A [Paseo](https://paseo.sh) plugin that surfaces internal Antigravity CLI (`agy`) checklists, live subagent activity, and background tasks directly in Paseo.

## Features

- **Separate native-style composer pills**:
  - **Tasks** (`2/5 tasks`): opens the live checklist popover from `update_steps`.
  - **Subagents** (`1 subagent working` / `3 subagents`): inspects every spawned subagent's live child transcript steps, final reply, and stop action.
  - **Background work** (`1 background task` / `2 bg done`): tracks background shell commands, daemons, timers, and cron jobs with live log tails and stop actions.
- **Inline timeline cards**: replaces raw `update_steps` and `invoke_subagent` tool calls in chat timelines with readable checklist and subagent cards.
- **Dockable inspector panel**: click **Pin** in any pill popover (or run `Antigravity Inspector: open panel` from the Command Center) to keep all three views docked beside the chat.

## Install

```bash
paseo plugin install cathaysia/paseo-agy-inspector
```

Requires Paseo `>= 0.18.1` and Antigravity CLI (`agy`).

## How it works

The server reads local Antigravity transcripts and task logs under `~/.gemini/antigravity-cli/brain/<conversationId>/.system_generated/` (overridable via `ANTIGRAVITY_BRAIN_DIR`) matched to each Paseo Antigravity agent's session ID. Stopping a running task or subagent sends a prompt instructing the agent to invoke `manage_task` or `manage_subagents`.

## Development

```bash
npm install
npm run typecheck
npm test
```

To test locally in Paseo:

```bash
paseo plugin install /path/to/paseo-agy-inspector
paseo plugin reload paseo-agy-inspector
```
