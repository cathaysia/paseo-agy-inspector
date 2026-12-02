Antigravity Inspector surfaces internal Antigravity CLI (`agy`) checklists, subagent progress, and background tasks inside Paseo.

## What it adds

- Replaces raw `update_steps` and `invoke_subagent` tool calls in the chat timeline with structured checklist and subagent cards.
- Adds a live composer pill on Antigravity sessions whenever steps, subagents, or background tasks are present, opening a tabbed popover.
- Adds a dockable Antigravity Inspector panel to keep checklists, live subagent logs, and background task output visible beside the chat.

## How it works

The server reads the local Antigravity transcript and task log files under `~/.gemini/antigravity-cli/brain/<conversationId>/.system_generated/` associated with each Paseo Antigravity session. Stopping a background task or subagent sends a steering prompt to the agent to invoke `manage_task` or `manage_subagents`.
