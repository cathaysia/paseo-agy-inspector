Antigravity Inspector surfaces internal Antigravity CLI (`agy`) checklists, dynamic workflows, subagent progress, and background tasks inside Paseo.

## What it adds

- Replaces raw `update_steps`, `run_workflow`, and `invoke_subagent` tool calls in the chat timeline with structured checklist, live horizontal-swimlane workflow, and subagent cards.
- Adds live composer pills on Antigravity sessions whenever steps, workflows, subagents, or background tasks are present, opening focused popovers.
- Adds a dockable Antigravity Inspector panel to keep checklists, live workflow phases and workers, subagent logs, and background task output visible beside the chat.

## How it works

The server reads the local Antigravity transcript and task log files under `~/.gemini/antigravity-cli/brain/<conversationId>/.system_generated/` associated with each Paseo Antigravity session. Stopping a background task or subagent sends a steering prompt to the agent to invoke `manage_task` or `manage_subagents`.
