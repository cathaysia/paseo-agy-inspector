import { z } from "zod";

export const stepStatusSchema = z.enum(["pending", "in_progress", "done", "skipped", "failed"]);
export type StepStatus = z.output<typeof stepStatusSchema>;

export const stepItemSchema = z.object({
  title: z.string(),
  status: stepStatusSchema,
});
export type StepItem = z.output<typeof stepItemSchema>;

export const stepListDataSchema = z.object({
  steps: z.array(stepItemSchema),
});
export type StepListData = z.output<typeof stepListDataSchema>;

export const subagentCallDataSchema = z.object({
  role: z.string(),
  typeName: z.string(),
  model: z.string().optional(),
  prompt: z.string(),
  status: z.enum(["running", "completed", "failed", "canceled"]).optional(),
});
export type SubagentCallData = z.output<typeof subagentCallDataSchema>;

export const workflowCallDataSchema = z.object({
  description: z.string(),
  taskId: z.string().optional(),
  script: z.string().optional(),
  scriptPath: z.string().optional(),
  cwd: z.string().optional(),
  status: z.enum(["running", "completed", "failed", "canceled"]).optional(),
});
export type WorkflowCallData = z.output<typeof workflowCallDataSchema>;

export const subagentActivityStepSchema = z.object({
  stepIndex: z.number().int(),
  kind: z.enum(["tool", "reply", "thinking", "system"]),
  summary: z.string(),
  status: z.string().optional(),
  timestamp: z.string().optional(),
});
export type SubagentActivityStep = z.output<typeof subagentActivityStepSchema>;

export const workflowStatusSchema = z.enum(["running", "completed", "failed", "cancelled"]);
export type WorkflowStatus = z.output<typeof workflowStatusSchema>;

export const workflowAgentStatusSchema = z.enum(["running", "done", "failed", "cancelled"]);
export type WorkflowAgentStatus = z.output<typeof workflowAgentStatusSchema>;

export const workflowAgentItemSchema = z.object({
  conversationId: z.string().optional(),
  role: z.string(),
  typeName: z.string(),
  status: workflowAgentStatusSchema,
  resultPreview: z.string().optional(),
  stepCount: z.number().int().nonnegative(),
  lastActivity: z.string().optional(),
  updatedAt: z.string().optional(),
  recentSteps: z.array(subagentActivityStepSchema),
});
export type WorkflowAgentItem = z.output<typeof workflowAgentItemSchema>;

export const workflowPhaseItemSchema = z.object({
  name: z.string(),
  logs: z.array(z.string()),
  agents: z.array(workflowAgentItemSchema),
});
export type WorkflowPhaseItem = z.output<typeof workflowPhaseItemSchema>;

export const workflowItemSchema = z.object({
  id: z.string(),
  taskId: z.string().optional(),
  description: z.string(),
  script: z.string().optional(),
  scriptPath: z.string().optional(),
  status: workflowStatusSchema,
  currentPhase: z.string().optional(),
  phases: z.array(workflowPhaseItemSchema),
  output: z.string().optional(),
  error: z.string().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  logPath: z.string().optional(),
});
export type WorkflowItem = z.output<typeof workflowItemSchema>;

export const subagentStatusSchema = z.enum(["running", "completed", "failed", "killed"]);
export type SubagentStatus = z.output<typeof subagentStatusSchema>;

export const subagentItemSchema = z.object({
  conversationId: z.string(),
  role: z.string(),
  typeName: z.string(),
  model: z.string().optional(),
  prompt: z.string().optional(),
  status: subagentStatusSchema,
  startedAt: z.string().optional(),
  updatedAt: z.string().optional(),
  stepCount: z.number().int().nonnegative(),
  lastActivity: z.string().optional(),
  recentSteps: z.array(subagentActivityStepSchema),
  finalReply: z.string().optional(),
  logPath: z.string().optional(),
});
export type SubagentItem = z.output<typeof subagentItemSchema>;

export const backgroundTaskKindSchema = z.enum(["command", "daemon", "timer", "cron", "other"]);
export type BackgroundTaskKind = z.output<typeof backgroundTaskKindSchema>;

export const backgroundTaskStatusSchema = z.enum(["running", "completed", "failed", "cancelled"]);
export type BackgroundTaskStatus = z.output<typeof backgroundTaskStatusSchema>;

export const backgroundTaskItemSchema = z.object({
  taskId: z.string(),
  kind: backgroundTaskKindSchema,
  description: z.string(),
  command: z.string().optional(),
  status: backgroundTaskStatusSchema,
  exitCode: z.number().int().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  logPath: z.string().optional(),
  logTail: z.string().optional(),
});
export type BackgroundTaskItem = z.output<typeof backgroundTaskItemSchema>;

export const agentInspectorSnapshotSchema = z.object({
  agentId: z.string(),
  sessionId: z.string().nullable(),
  steps: z.array(stepItemSchema),
  workflows: z.array(workflowItemSchema),
  subagents: z.array(subagentItemSchema),
  backgroundTasks: z.array(backgroundTaskItemSchema),
  updatedAt: z.string(),
});
export type AgentInspectorSnapshot = z.output<typeof agentInspectorSnapshotSchema>;

export const agentSummarySchema = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  stepsDone: z.number().int().nonnegative(),
  stepsTotal: z.number().int().nonnegative(),
  activeStepTitle: z.string().nullable(),
  runningWorkflows: z.number().int().nonnegative(),
  totalWorkflows: z.number().int().nonnegative(),
  activeWorkflowDescription: z.string().nullable(),
  activeWorkflowPhase: z.string().nullable(),
  runningSubagents: z.number().int().nonnegative(),
  totalSubagents: z.number().int().nonnegative(),
  runningTasks: z.number().int().nonnegative(),
  totalTasks: z.number().int().nonnegative(),
});
export type AgentSummary = z.output<typeof agentSummarySchema>;

export const summariesEventSchema = z.object({
  agents: z.array(agentSummarySchema),
});
export type SummariesEvent = z.output<typeof summariesEventSchema>;
