import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { agentInspectorSnapshotSchema, summariesEventSchema } from "./schemas";

export const watchSummariesSub = defineSubscription({
  name: "agy.inspector.summaries",
  input: z.object({}),
  event: summariesEventSchema,
});

export const watchAgentInspectorSub = defineSubscription({
  name: "agy.inspector.watch",
  input: z.object({ agentId: z.string().min(1) }),
  event: agentInspectorSnapshotSchema,
});

export const getTaskLogRpc = defineRpc({
  name: "agy.inspector.task_log",
  input: z.object({
    agentId: z.string().min(1),
    taskId: z.string().min(1),
  }),
  output: z.object({
    logTail: z.string(),
    logPath: z.string().nullable(),
  }),
});

export const stopTaskRpc = defineRpc({
  name: "agy.inspector.stop_task",
  input: z.object({
    agentId: z.string().min(1),
    taskId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});

export const stopSubagentRpc = defineRpc({
  name: "agy.inspector.stop_subagent",
  input: z.object({
    agentId: z.string().min(1),
    conversationId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});
