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

export const subagentActivityStepSchema = z.object({
  stepIndex: z.number().int(),
  kind: z.enum(["tool", "reply", "thinking", "system"]),
  summary: z.string(),
  status: z.string().optional(),
  timestamp: z.string().optional(),
});
export type SubagentActivityStep = z.output<typeof subagentActivityStepSchema>;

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
