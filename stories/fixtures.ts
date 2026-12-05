import type {
  AgentInspectorSnapshot,
  AgentSummary,
  StepItem,
  SubagentItem,
  WorkflowAgentItem,
  WorkflowItem,
} from "../shared/schemas";

export const storyAgentId = "agy-agent-storybook";
export const storyWorkspaceId = "ws-storybook";

export const runningSteps: StepItem[] = [
  { title: "Trace Antigravity transcript format", status: "done" },
  { title: "Model workflow phases and worker transcripts", status: "done" },
  { title: "Build the live inspector panel", status: "in_progress" },
  { title: "Add composer pills and timeline renderers", status: "pending" },
  { title: "Verify against a real agy session", status: "pending" },
];

export const completedSteps: StepItem[] = runningSteps.map((step) => ({
  ...step,
  status: "done",
}));

const runningAgent: WorkflowAgentItem = {
  conversationId: "conv-worker-1",
  role: "transcript-researcher",
  typeName: "research",
  status: "running",
  stepCount: 18,
  lastActivity: "Reading `.system_generated/transcript.jsonl` lines 480–512",
  recentSteps: [
    {
      stepIndex: 17,
      kind: "tool",
      summary: "rg -n 'update_steps|run_workflow' brain/",
      status: "completed",
    },
    {
      stepIndex: 18,
      kind: "thinking",
      summary: "Mapping phase boundaries to worker conversations",
      status: "running",
    },
  ],
};

const doneAgent: WorkflowAgentItem = {
  conversationId: "conv-worker-2",
  role: "workflow-implementer",
  typeName: "implement",
  status: "done",
  stepCount: 24,
  resultPreview: "Added phase parsing and worker transcript tailing.",
  lastActivity: "Finished editing server/workflow-parser.ts",
  recentSteps: [
    {
      stepIndex: 23,
      kind: "tool",
      summary: "apply_patch server/workflow-parser.ts",
      status: "completed",
    },
    {
      stepIndex: 24,
      kind: "reply",
      summary: "Workflow parsing is implemented and covered by parser tests.",
      status: "completed",
    },
  ],
};

const failedAgent: WorkflowAgentItem = {
  role: "a11y-auditor",
  typeName: "review",
  status: "failed",
  stepCount: 9,
  resultPreview: "Could not read the expected contrast token.",
  recentSteps: [
    {
      stepIndex: 9,
      kind: "system",
      summary: "Missing fixture token: statusDotRunning",
      status: "failed",
    },
  ],
};

const completedAgent: WorkflowAgentItem = {
  conversationId: "conv-worker-3",
  role: "docs-writer",
  typeName: "docs",
  status: "done",
  stepCount: 12,
  resultPreview: "Documented the new workflow inspector and stop controls.",
  recentSteps: [],
};

export const runningWorkflow: WorkflowItem = {
  id: "workflow-storybook-running",
  taskId: "task/workflow-42",
  description: "Inspect transcript pipeline and render live workflows",
  scriptPath: "~/.gemini/antigravity-cli/workflows/transcript_audit.py",
  status: "running",
  currentPhase: "Implement",
  phases: [
    {
      name: "Research",
      logs: [
        "Collected 7 transcript snapshots",
        "Found update_steps payloads in 4 sessions",
        "Identified workflow task log directory",
      ],
      agents: [doneAgent],
    },
    {
      name: "Implement",
      logs: [
        "Streaming phase worker activity",
        "Workflow parser emitted 4 phases",
        "Rendering horizontal swimlanes",
      ],
      agents: [runningAgent, completedAgent],
    },
    {
      name: "Verify",
      logs: ["Waiting for implementation to settle"],
      agents: [failedAgent],
    },
    {
      name: "Report",
      logs: [],
      agents: [],
    },
  ],
  startedAt: new Date(Date.now() - 7 * 60 * 1000 - 24 * 1000).toISOString(),
  logPath: "/tmp/paseo-agy-inspector/storybook.log",
};

export const completedWorkflow: WorkflowItem = {
  ...runningWorkflow,
  id: "workflow-storybook-completed",
  taskId: "task/workflow-41",
  description: "Audit composer pill responsive layout",
  status: "completed",
  currentPhase: undefined,
  phases: [
    {
      name: "Inspect",
      logs: ["Measured pill widths at 394px and 640px"],
      agents: [completedAgent],
    },
    {
      name: "Polish",
      logs: ["Adjusted title truncation", "Verified keyboard focus order"],
      agents: [doneAgent],
    },
  ],
  output:
    "No overflow at 320px.\nAll icon buttons retain a 24px hit target.\nDark and light themes both pass contrast checks.",
  startedAt: new Date(Date.now() - 32 * 60 * 1000).toISOString(),
  finishedAt: new Date(Date.now() - 29 * 60 * 1000).toISOString(),
};

export const runningSubagent: SubagentItem = {
  conversationId: "conv-subagent-1",
  role: "transcript-researcher",
  typeName: "research",
  model: "gemini-3-pro",
  prompt:
    "Read the latest Antigravity session transcripts and describe the exact shape of run_workflow phases, worker conversations, and task log rotations.",
  status: "running",
  startedAt: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
  stepCount: 18,
  lastActivity: "Reading transcript line 512 of 640",
  recentSteps: [
    {
      stepIndex: 16,
      kind: "tool",
      summary: "rg -n 'run_workflow' ~/.gemini/antigravity-cli/brain",
      status: "completed",
    },
    {
      stepIndex: 17,
      kind: "thinking",
      summary: "Comparing phase names across two sessions",
      status: "completed",
    },
    {
      stepIndex: 18,
      kind: "tool",
      summary: "sed -n '480,560p' transcript.jsonl",
      status: "running",
    },
  ],
};

export const completedSubagent: SubagentItem = {
  conversationId: "conv-subagent-2",
  role: "parser-verifier",
  typeName: "review",
  model: "gemini-3-flash",
  prompt: "Check parser behavior for missing logs, empty phases, and rotated transcripts.",
  status: "completed",
  startedAt: new Date(Date.now() - 14 * 60 * 1000).toISOString(),
  stepCount: 11,
  lastActivity: "Finished verification",
  recentSteps: [],
  finalReply:
    "Covered empty phase logs, missing phase names, cancelled workflows, and truncated final lines. No additional parser edge cases found.",
};

export const storySnapshot: AgentInspectorSnapshot = {
  agentId: storyAgentId,
  sessionId: "conv-agy-storybook",
  steps: runningSteps,
  workflows: [runningWorkflow, completedWorkflow],
  subagents: [runningSubagent, completedSubagent],
  backgroundTasks: [
    {
      taskId: "task/bg-1",
      kind: "daemon",
      description: "Watch Antigravity transcripts",
      command: "node scripts/watch-transcripts.mjs",
      status: "running",
      startedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      logPath: "/tmp/paseo-agy-inspector/storybook.log",
      logTail:
        "[watcher] transcript change detected\n[watcher] 42 lines appended\n[watcher] notified 3 subscribers",
    },
    {
      taskId: "task/bg-2",
      kind: "command",
      description: "Run parser tests",
      command: "npm test",
      status: "completed",
      exitCode: 0,
      startedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      finishedAt: new Date(Date.now() - 19 * 60 * 1000).toISOString(),
      logTail: "tests 31\nsuites 5\npass 31\nfail 0",
    },
    {
      taskId: "task/bg-3",
      kind: "cron",
      description: "Rotate task log cache",
      status: "failed",
      exitCode: 1,
      logTail: "ENOENT: no such file or directory, open '.cache/agy/task.log'",
    },
  ],
  updatedAt: new Date().toISOString(),
};

export const storySummary: AgentSummary = {
  agentId: storyAgentId,
  workspaceId: storyWorkspaceId,
  stepsDone: 2,
  stepsTotal: 5,
  activeStepTitle: "Build the live inspector panel",
  runningWorkflows: 1,
  totalWorkflows: 2,
  activeWorkflowDescription: runningWorkflow.description,
  activeWorkflowPhase: "Implement",
  runningSubagents: 1,
  totalSubagents: 2,
  runningTasks: 1,
  totalTasks: 3,
};

export const idleSnapshot: AgentInspectorSnapshot = {
  agentId: storyAgentId,
  sessionId: null,
  steps: [],
  workflows: [],
  subagents: [],
  backgroundTasks: [],
  updatedAt: new Date().toISOString(),
};

export const emptySummary: AgentSummary = {
  agentId: storyAgentId,
  workspaceId: storyWorkspaceId,
  stepsDone: 0,
  stepsTotal: 0,
  activeStepTitle: null,
  runningWorkflows: 0,
  totalWorkflows: 0,
  activeWorkflowDescription: null,
  activeWorkflowPhase: null,
  runningSubagents: 0,
  totalSubagents: 0,
  runningTasks: 0,
  totalTasks: 0,
};
