import {
  decodeStringArg,
  parseStepsValue,
  parseSubagentCallInput,
  parseWorkflowCallInput,
} from "../shared/parsers.ts";
import type {
  BackgroundTaskItem,
  BackgroundTaskKind,
  StepItem,
  SubagentActivityStep,
  SubagentItem,
  WorkflowItem,
} from "../shared/schemas.ts";
import {
  extractWorkflowError,
  isWorkflowSystemMessageContent,
  parseSyncWorkflowResult,
  parseWorkflowSystemMessage,
} from "./workflow-parser.ts";

interface RawToolCall {
  name?: string;
  args?: Record<string, unknown>;
}

interface RawTranscriptLine {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  error?: string;
  created_at?: string;
  thinking?: string;
  response?: string;
  content?: string;
  tool_calls?: RawToolCall[];
}

export interface ParsedParentTranscript {
  steps: StepItem[];
  workflows: WorkflowItem[];
  subagents: SubagentItem[];
  backgroundTasks: BackgroundTaskItem[];
}

export interface ParsedChildTranscript {
  stepCount: number;
  recentSteps: SubagentActivityStep[];
  lastActivity?: string;
  updatedAt?: string;
  finalReply?: string;
}

interface PendingSubagentCall {
  role: string;
  typeName: string;
  model?: string;
  prompt?: string;
  startedAt?: string;
}

interface PendingTaskCall {
  toolName: "run_command" | "schedule";
  command?: string;
  summary?: string;
  isDaemon: boolean;
  cronExpression?: string;
  durationSeconds?: number;
  prompt?: string;
  startedAt?: string;
}

interface PendingWorkflowCall {
  description: string;
  script?: string;
  scriptPath?: string;
  startedAt?: string;
}

const MAX_RECENT_SUBAGENT_STEPS = 8;
const MAX_REPLY_PREVIEW_CHARS = 1800;
const MAX_WORKFLOW_SCRIPT_PREVIEW_CHARS = 2400;

export function parseJsonlLines(content: string): RawTranscriptLine[] {
  const rows: RawTranscriptLine[] = [];
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        rows.push(parsed as RawTranscriptLine);
      }
    } catch {
      // Ignore partial trailing JSON lines while agy is actively appending.
    }
  }
  return rows;
}

function parseBoolArg(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const decoded = decodeStringArg(value)?.trim().toLowerCase();
  return decoded === "true";
}

function parseNumberArg(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const decoded = decodeStringArg(value);
  if (!decoded) return undefined;
  const n = Number(decoded);
  return Number.isFinite(n) ? n : undefined;
}

function parseStringArrayArg(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => decodeStringArg(v)).filter((v): v is string => Boolean(v));
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === "string");
      }
    } catch {
      return [];
    }
  }
  return [];
}

function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

function stripTimestampHeaders(content: string): string {
  return content.replace(/^(?:(?:Created At|Completed At):[^\n]*\n)+/, "").trimStart();
}

function extractCreatedSubagentJson(
  body: string,
): { conversationId: string; logPath?: string } | null {
  const marker = "Created the following subagent:";
  if (!body.startsWith(marker)) return null;
  const braceStart = body.indexOf("{", marker.length);
  if (braceStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let braceEnd = -1;
  for (let i = braceStart; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        braceEnd = i;
        break;
      }
    }
  }
  if (braceEnd === -1) return null;

  try {
    const parsed: unknown = JSON.parse(body.slice(braceStart, braceEnd + 1));
    if (typeof parsed !== "object" || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.conversationId !== "string" || !obj.conversationId.trim()) return null;
    const logUri = typeof obj.logAbsoluteUri === "string" ? obj.logAbsoluteUri : undefined;
    return { conversationId: obj.conversationId.trim(), logPath: logUri };
  } catch {
    return null;
  }
}

interface ParsedSystemMessageBlock {
  timestamp?: string;
  sender: string;
  content: string;
}

function parseSystemMessages(content: string): ParsedSystemMessageBlock[] {
  const blocks: ParsedSystemMessageBlock[] = [];
  const headerRe = /\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)\s+priority=[^\s]+\s+content=/g;
  const matches = [...content.matchAll(headerRe)];
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const bodyStart = (current.index ?? 0) + current[0].length;
    const bodyEnd =
      i + 1 < matches.length ? (matches[i + 1].index ?? content.length) : content.length;
    const body = content
      .slice(bodyStart, bodyEnd)
      .replace(/\s*<\/SYSTEM_MESSAGE>\s*$/i, "")
      .trim();
    blocks.push({
      timestamp: current[1],
      sender: current[2],
      content: body,
    });
  }
  return blocks;
}

function inferTaskKind(description: string, call?: PendingTaskCall): BackgroundTaskKind {
  if (call?.toolName === "schedule") {
    if (call.cronExpression) return "cron";
    return "timer";
  }
  if (/^Cron:/i.test(description)) return "cron";
  if (/^Timer:/i.test(description)) return "timer";
  if (call?.isDaemon) return "daemon";
  if (call?.toolName === "run_command") return "command";
  return "other";
}

function findExactPendingTaskIndex(pending: PendingTaskCall[], description: string): number {
  const lowerDesc = description.toLowerCase();
  return pending.findIndex((call) => {
    if (call.toolName === "schedule" && /^(timer|cron):/i.test(description)) {
      return !call.prompt || lowerDesc.includes(call.prompt.slice(0, 24).toLowerCase());
    }
    if (call.toolName === "run_command") {
      return (
        (call.command && lowerDesc.includes(call.command.slice(0, 24).toLowerCase())) ||
        (call.summary && lowerDesc.includes(call.summary.toLowerCase()))
      );
    }
    return false;
  });
}

function findExactPendingWorkflowIndex(
  pending: PendingWorkflowCall[],
  description: string,
): number {
  const trimmed = description.trim();
  if (!trimmed) return -1;
  const lowerDesc = trimmed.toLowerCase();
  return pending.findIndex((call) => {
    const callDesc = call.description.trim().toLowerCase();
    if (callDesc && (lowerDesc === callDesc || lowerDesc.includes(callDesc))) return true;
    if (call.scriptPath && lowerDesc.includes(call.scriptPath.toLowerCase())) return true;
    return false;
  });
}

function takePendingWorkflowCall(
  pending: PendingWorkflowCall[],
  description?: string,
): PendingWorkflowCall | undefined {
  if (pending.length === 0) return undefined;
  if (description) {
    const exactIdx = findExactPendingWorkflowIndex(pending, description);
    if (exactIdx >= 0) return pending.splice(exactIdx, 1)[0];
  }
  return pending.shift();
}

interface ParentParseState {
  conversationId?: string;
  steps: StepItem[];
  pendingWorkflows: PendingWorkflowCall[];
  workflowsById: Map<string, WorkflowItem>;
  workflowOrder: string[];
  pendingSubagents: PendingSubagentCall[];
  subagentsById: Map<string, SubagentItem>;
  subagentOrder: string[];
  pendingTaskCalls: PendingTaskCall[];
  tasksById: Map<string, BackgroundTaskItem>;
  taskOrder: string[];
}

function applyPlannerToolCalls(row: RawTranscriptLine, state: ParentParseState): void {
  if (!Array.isArray(row.tool_calls)) return;
  for (const call of row.tool_calls) {
    if (!call.name) continue;
    const args = call.args ?? {};

    if (call.name === "update_steps") {
      const parsed = parseStepsValue(args.steps);
      if (parsed.length > 0) state.steps = parsed;
      continue;
    }

    if (call.name === "invoke_subagent") {
      const parsed = parseSubagentCallInput(args);
      if (parsed) {
        state.pendingSubagents.push({
          role: parsed.role,
          typeName: parsed.typeName,
          model: parsed.model,
          prompt: parsed.prompt,
          startedAt: row.created_at,
        });
      }
      continue;
    }

    if (call.name === "send_message") {
      const recipient = decodeStringArg(args.Recipient)?.trim();
      const sub = recipient ? state.subagentsById.get(recipient) : undefined;
      if (sub && sub.status !== "killed") {
        sub.status = "running";
        sub.updatedAt = row.created_at ?? sub.updatedAt;
      }
      continue;
    }

    if (call.name === "manage_subagents") {
      const action = decodeStringArg(args.Action)?.trim().toLowerCase();
      if (action === "kill_all") {
        for (const sub of state.subagentsById.values()) {
          if (sub.status === "running") {
            sub.status = "killed";
            sub.updatedAt = row.created_at ?? sub.updatedAt;
          }
        }
      } else if (action === "kill") {
        for (const id of parseStringArrayArg(args.ConversationIds)) {
          const sub = state.subagentsById.get(id);
          if (sub && sub.status === "running") {
            sub.status = "killed";
            sub.updatedAt = row.created_at ?? sub.updatedAt;
          }
        }
      }
      continue;
    }

    if (call.name === "run_workflow") {
      const parsed = parseWorkflowCallInput(args);
      if (parsed) {
        state.pendingWorkflows.push({
          description: parsed.description,
          script: parsed.script
            ? truncateText(parsed.script, MAX_WORKFLOW_SCRIPT_PREVIEW_CHARS)
            : undefined,
          scriptPath: parsed.scriptPath,
          startedAt: row.created_at,
        });
        if (state.pendingWorkflows.length > 24) state.pendingWorkflows.shift();
      }
      continue;
    }

    if (call.name === "run_command") {
      state.pendingTaskCalls.push({
        toolName: "run_command",
        command: decodeStringArg(args.CommandLine),
        summary: decodeStringArg(args.toolSummary),
        isDaemon: parseBoolArg(args.IsDaemon),
        startedAt: row.created_at,
      });
      if (state.pendingTaskCalls.length > 24) state.pendingTaskCalls.shift();
      continue;
    }

    if (call.name === "schedule") {
      state.pendingTaskCalls.push({
        toolName: "schedule",
        cronExpression: decodeStringArg(args.CronExpression),
        durationSeconds: parseNumberArg(args.DurationSeconds),
        prompt: decodeStringArg(args.Prompt),
        isDaemon: parseBoolArg(args.IsDaemon),
        startedAt: row.created_at,
      });
      if (state.pendingTaskCalls.length > 24) state.pendingTaskCalls.shift();
      continue;
    }

    if (call.name === "manage_task") {
      const action = decodeStringArg(args.Action)?.trim().toLowerCase();
      const taskId = decodeStringArg(args.TaskId)?.trim();
      if (action === "kill" && taskId) {
        const workflow = state.workflowsById.get(taskId);
        if (workflow && workflow.status === "running") {
          workflow.status = "cancelled";
          workflow.finishedAt = row.created_at ?? workflow.finishedAt;
        }
        const task = state.tasksById.get(taskId);
        if (task && task.status === "running") {
          task.status = "cancelled";
          task.finishedAt = row.created_at ?? task.finishedAt;
        }
      }
    }
  }
}

function addWorkflowItem(state: ParentParseState, item: WorkflowItem): void {
  if (state.workflowsById.has(item.id)) return;
  state.workflowOrder.push(item.id);
  state.workflowsById.set(item.id, item);
}

function promoteTaskToWorkflow(
  state: ParentParseState,
  taskId: string,
  description?: string,
): WorkflowItem | undefined {
  const existing = state.workflowsById.get(taskId);
  if (existing) return existing;
  const task = state.tasksById.get(taskId);
  if (!task) return undefined;
  state.tasksById.delete(taskId);
  const idx = state.taskOrder.indexOf(taskId);
  if (idx >= 0) state.taskOrder.splice(idx, 1);
  const promoted: WorkflowItem = {
    id: taskId,
    taskId,
    description: description || task.description,
    status: task.status,
    phases: [],
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    logPath: task.logPath,
  };
  addWorkflowItem(state, promoted);
  return promoted;
}

function applyGenericResult(row: RawTranscriptLine, state: ParentParseState): void {
  if (typeof row.content !== "string") return;
  const body = stripTimestampHeaders(row.content);

  const createdSub =
    state.pendingSubagents.length > 0 ? extractCreatedSubagentJson(body) : null;
  if (createdSub) {
    const meta = state.pendingSubagents.shift();
    if (!state.subagentsById.has(createdSub.conversationId)) {
      state.subagentOrder.push(createdSub.conversationId);
      state.subagentsById.set(createdSub.conversationId, {
        conversationId: createdSub.conversationId,
        role: meta?.role || "Subagent",
        typeName: meta?.typeName || "subagent",
        model: meta?.model,
        prompt: meta?.prompt,
        status: "running",
        startedAt: meta?.startedAt ?? row.created_at,
        updatedAt: row.created_at,
        stepCount: 0,
        recentSteps: [],
        logPath: createdSub.logPath,
      });
    }
    return;
  }

  const syncWorkflow =
    state.pendingWorkflows.length > 0 ? parseSyncWorkflowResult(body) : null;
  if (syncWorkflow) {
    const meta = takePendingWorkflowCall(state.pendingWorkflows, syncWorkflow.description);
    const id = `step-${row.step_index ?? state.workflowOrder.length}`;
    addWorkflowItem(state, {
      id,
      description: syncWorkflow.description || meta?.description || "Workflow",
      script: meta?.script,
      scriptPath: meta?.scriptPath,
      status: "completed",
      currentPhase: syncWorkflow.parsed.currentPhase,
      phases: syncWorkflow.parsed.phases,
      output: syncWorkflow.parsed.output,
      startedAt: meta?.startedAt ?? row.created_at,
      finishedAt: row.created_at,
      logPath: syncWorkflow.parsed.logPath,
    });
    return;
  }

  const syncWorkflowError =
    state.pendingWorkflows.length > 0 ? extractWorkflowError(body, row.error) : null;
  if (syncWorkflowError) {
    const meta = state.pendingWorkflows.shift();
    const id = `step-${row.step_index ?? state.workflowOrder.length}`;
    addWorkflowItem(state, {
      id,
      description: meta?.description || "Workflow",
      script: meta?.script,
      scriptPath: meta?.scriptPath,
      status: "failed",
      phases: [],
      error: syncWorkflowError,
      startedAt: meta?.startedAt ?? row.created_at,
      finishedAt: row.created_at,
    });
    return;
  }

  const bgMatch = /^Tool is running as a background task with task id:\s*([A-Za-z0-9._-]+\/task-\d+)/.exec(body);
  if (bgMatch) {
    const taskId = bgMatch[1].trim();
    if (state.conversationId && !taskId.startsWith(`${state.conversationId}/`)) {
      return;
    }
    const descMatch = /\nTask Description:\s*([^\n]+)/.exec(body);
    const logMatch = /\nTask logs are available at:\s*([^\s\n]+)/.exec(body);
    const rawDescription = descMatch?.[1]?.trim();
    const logPath = logMatch?.[1]?.trim();

    const exactWorkflowIdx = findExactPendingWorkflowIndex(
      state.pendingWorkflows,
      rawDescription ?? "",
    );
    const exactTaskIdx = findExactPendingTaskIndex(
      state.pendingTaskCalls,
      rawDescription ?? "",
    );
    const isWorkflowBg =
      exactWorkflowIdx >= 0 ||
      (exactTaskIdx < 0 &&
        state.pendingWorkflows.length > 0 &&
        (state.pendingTaskCalls.length === 0 ||
          !rawDescription ||
          /^run_workflow\b/i.test(rawDescription)));

    if (isWorkflowBg) {
      const workflowCall =
        exactWorkflowIdx >= 0
          ? state.pendingWorkflows.splice(exactWorkflowIdx, 1)[0]
          : state.pendingWorkflows.shift();
      addWorkflowItem(state, {
        id: taskId,
        taskId,
        description: rawDescription || workflowCall?.description || taskId,
        script: workflowCall?.script,
        scriptPath: workflowCall?.scriptPath,
        status: "running",
        phases: [],
        startedAt: workflowCall?.startedAt ?? row.created_at,
        logPath,
      });
      return;
    }

    const matchedCall =
      exactTaskIdx >= 0
        ? state.pendingTaskCalls.splice(exactTaskIdx, 1)[0]
        : state.pendingTaskCalls.shift();
    const description =
      rawDescription || matchedCall?.summary || matchedCall?.command || taskId;
    const kind = inferTaskKind(description, matchedCall);
    if (!state.tasksById.has(taskId)) {
      state.taskOrder.push(taskId);
      state.tasksById.set(taskId, {
        taskId,
        kind,
        description,
        command: matchedCall?.command,
        status: "running",
        startedAt: matchedCall?.startedAt ?? row.created_at,
        logPath,
      });
    }
    return;
  }

  const cancelMatch = /^Task\s+"([^"]+)"\s+cancelled\./.exec(body);
  if (cancelMatch) {
    const workflow = state.workflowsById.get(cancelMatch[1]);
    if (workflow) {
      workflow.status = "cancelled";
      workflow.finishedAt = row.created_at ?? workflow.finishedAt;
    }
    const task = state.tasksById.get(cancelMatch[1]);
    if (task) {
      task.status = "cancelled";
      task.finishedAt = row.created_at ?? task.finishedAt;
    }
    return;
  }

  const statusMatch = /^Task:\s*([^\s\n]+)\s*\nStatus:\s*([A-Z_]+)/.exec(body);
  if (statusMatch) {
    const reported = statusMatch[2];
    const target = state.workflowsById.get(statusMatch[1]) ?? state.tasksById.get(statusMatch[1]);
    if (!target) return;
    if (reported === "COMPLETED" || reported === "DONE") {
      target.status = "completed";
      target.finishedAt = row.created_at ?? target.finishedAt;
    } else if (reported === "FAILED" || reported === "ERROR") {
      target.status = "failed";
      target.finishedAt = row.created_at ?? target.finishedAt;
    } else if (reported === "CANCELLED" || reported === "KILLED") {
      target.status = "cancelled";
      target.finishedAt = row.created_at ?? target.finishedAt;
    }
  }
}

function applySystemMessage(row: RawTranscriptLine, state: ParentParseState): void {
  if (typeof row.content !== "string") return;
  for (const msg of parseSystemMessages(row.content)) {
    const sub = state.subagentsById.get(msg.sender);
    if (sub) {
      if (sub.status !== "killed") {
        sub.status = "completed";
      }
      sub.updatedAt = msg.timestamp ?? row.created_at ?? sub.updatedAt;
      if (msg.content) {
        sub.finalReply = truncateText(msg.content, MAX_REPLY_PREVIEW_CHARS);
      }
      continue;
    }

    let workflow = state.workflowsById.get(msg.sender);
    if (!workflow && state.tasksById.has(msg.sender) && isWorkflowSystemMessageContent(msg.content)) {
      workflow = promoteTaskToWorkflow(state, msg.sender);
    }
    if (workflow) {
      const parsedMsg = parseWorkflowSystemMessage(msg.content);
      if (parsedMsg) {
        workflow.status = parsedMsg.status;
        workflow.finishedAt = msg.timestamp ?? row.created_at ?? workflow.finishedAt;
        if (parsedMsg.description) workflow.description = parsedMsg.description;
        if (parsedMsg.logPath) workflow.logPath = parsedMsg.logPath;
        if (parsedMsg.error) workflow.error = parsedMsg.error;
        if (parsedMsg.parsed) {
          if (parsedMsg.parsed.phases.length > 0) workflow.phases = parsedMsg.parsed.phases;
          if (parsedMsg.parsed.currentPhase) workflow.currentPhase = parsedMsg.parsed.currentPhase;
          if (parsedMsg.parsed.output) workflow.output = parsedMsg.parsed.output;
        }
      }
      continue;
    }

    const task = state.tasksById.get(msg.sender);
    if (!task) continue;
    const exitMatch = /Command exited with code\s+(-?\d+)/.exec(msg.content);
    const failed = /failed with result:/i.test(msg.content);
    const finished = /finished with result:/i.test(msg.content);
    if (failed) {
      const exitCode = exitMatch ? Number(exitMatch[1]) : undefined;
      task.exitCode = exitCode;
      task.status = "failed";
      task.finishedAt = msg.timestamp ?? row.created_at ?? task.finishedAt;
    } else if (finished || exitMatch) {
      const exitCode = exitMatch ? Number(exitMatch[1]) : undefined;
      task.exitCode = exitCode;
      task.status = exitCode !== undefined && exitCode !== 0 ? "failed" : "completed";
      task.finishedAt = msg.timestamp ?? row.created_at ?? task.finishedAt;
    } else if (task.kind === "timer") {
      task.status = "completed";
      task.finishedAt = msg.timestamp ?? row.created_at ?? task.finishedAt;
    } else if (/cancelled|canceled|stopped/i.test(msg.content)) {
      task.status = "cancelled";
      task.finishedAt = msg.timestamp ?? row.created_at ?? task.finishedAt;
    }
  }
}

export function parseParentTranscript(
  content: string,
  conversationId?: string,
): ParsedParentTranscript {
  const state: ParentParseState = {
    conversationId,
    steps: [],
    pendingWorkflows: [],
    workflowsById: new Map(),
    workflowOrder: [],
    pendingSubagents: [],
    subagentsById: new Map(),
    subagentOrder: [],
    pendingTaskCalls: [],
    tasksById: new Map(),
    taskOrder: [],
  };

  for (const row of parseJsonlLines(content)) {
    if (row.type === "PLANNER_RESPONSE") applyPlannerToolCalls(row, state);
    else if (row.type === "GENERIC") applyGenericResult(row, state);
    else if (row.type === "SYSTEM_MESSAGE") applySystemMessage(row, state);
  }

  return {
    steps: state.steps,
    workflows: state.workflowOrder
      .map((id) => state.workflowsById.get(id))
      .filter((item): item is WorkflowItem => item !== undefined),
    subagents: state.subagentOrder
      .map((id) => state.subagentsById.get(id))
      .filter((item): item is SubagentItem => item !== undefined),
    backgroundTasks: state.taskOrder
      .map((id) => state.tasksById.get(id))
      .filter((item): item is BackgroundTaskItem => item !== undefined),
  };
}

export function parseChildSubagentTranscript(content: string): ParsedChildTranscript {
  const rows = parseJsonlLines(content);
  const activity: SubagentActivityStep[] = [];
  let updatedAt: string | undefined;
  let finalReply: string | undefined;

  for (const row of rows) {
    if (row.created_at) updatedAt = row.created_at;
    const stepIndex = typeof row.step_index === "number" ? row.step_index : activity.length;

    if (row.type === "PLANNER_RESPONSE") {
      if (Array.isArray(row.tool_calls) && row.tool_calls.length > 0) {
        const names = row.tool_calls
          .map((call) => {
            const summary = decodeStringArg(call.args?.toolSummary)?.trim();
            return summary ? `${call.name} (${summary})` : call.name || "tool";
          })
          .join(", ");
        activity.push({
          stepIndex,
          kind: "tool",
          summary: truncateText(names, 140),
          status: row.status,
          timestamp: row.created_at,
        });
      } else if (typeof row.response === "string" && row.response.trim()) {
        const clean = row.response.trim();
        finalReply = truncateText(clean, MAX_REPLY_PREVIEW_CHARS);
        activity.push({
          stepIndex,
          kind: "reply",
          summary: truncateText(clean.split("\n")[0] || clean, 140),
          status: row.status,
          timestamp: row.created_at,
        });
      } else if (typeof row.thinking === "string" && row.thinking.trim()) {
        activity.push({
          stepIndex,
          kind: "thinking",
          summary: truncateText(row.thinking.split("\n")[0] || row.thinking, 140),
          status: row.status,
          timestamp: row.created_at,
        });
      }
    }
  }

  const recentSteps = activity.slice(-MAX_RECENT_SUBAGENT_STEPS);
  const lastActivity = recentSteps[recentSteps.length - 1]?.summary;

  return {
    stepCount: activity.length,
    recentSteps,
    lastActivity,
    updatedAt,
    finalReply,
  };
}
