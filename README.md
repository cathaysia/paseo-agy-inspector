# paseo-agy-inspector

A [Paseo](https://paseo.sh) plugin that surfaces internal Antigravity CLI (`agy`) checklists, dynamic workflows, live subagent activity, and background tasks directly in Paseo.

[Open the Storybook preview](https://cathaysia.github.io/paseo-agy-inspector/)

## Features

- **Separate native-style composer pills**:
  - **Tasks** (`2/5 tasks`): opens the live checklist popover from `update_steps`.
  - **Workflows** (`1 workflow running` / `2 workflows`): renders `run_workflow` stages as horizontal swimlanes (or vertical stage list) with live phase logs, nested worker tiles with child transcript steps, output, and stop actions.
  - **Subagents** (`1 subagent working` / `3 subagents`): inspects every spawned subagent's live child transcript steps, final reply, and stop action.
  - **Background work** (`1 background task` / `2 bg done`): tracks background shell commands, daemons, timers, and cron jobs with live log tails and stop actions.
- **Inline timeline cards**: replaces raw `update_steps`, `run_workflow`, and `invoke_subagent` tool calls in chat timelines with readable checklist, live swimlane workflow, and subagent cards.
- **Dockable inspector panel**: click **Pin** in any pill popover (or run `Antigravity Inspector: open panel` from the Command Center) to keep all four views docked beside the chat.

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

Preview the plugin UI in Storybook:

```bash
npm run storybook
npm run build-storybook
```

Storybook is published automatically to GitHub Pages from `main` by
`.github/workflows/pages.yml`. In the repository's **Settings → Pages**, set
**Source** to **GitHub Actions**.

To test locally in Paseo:

```bash
paseo plugin install /path/to/paseo-agy-inspector
paseo plugin reload paseo-agy-inspector
```
