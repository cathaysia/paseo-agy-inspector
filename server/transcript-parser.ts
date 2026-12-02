import { decodeStringArg, parseStepsValue, parseSubagentCallInput } from "../shared/parsers.ts";
import type {
  BackgroundTaskItem,
  BackgroundTaskKind,
  StepItem,
  SubagentActivityStep,
  SubagentItem,
} from "../shared/schemas.ts";

interface RawToolCall {
  name?: string;
  args?: Record<string, unknown>;
}

interface RawTranscriptLine {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  created_at?: string;
  thinking?: string;
  response?: string;
  content?: string;
  tool_calls?: RawToolCall[];
}

export interface ParsedParentTranscript {
  steps: StepItem[];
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

const MAX_RECENT_SUBAGENT_STEPS = 8;
const MAX_REPLY_PREVIEW_CHARS = 1800;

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

function matchPendingTaskCall(
  pending: PendingTaskCall[],
  description: string,
): PendingTaskCall | undefined {
  if (pending.length === 0) return undefined;
  const lowerDesc = description.toLowerCase();
  const exactIdx = pending.findIndex((call) => {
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
  const index = exactIdx >= 0 ? exactIdx : 0;
  return pending.splice(index, 1)[0];
}

interface ParentParseState {
  conversationId?: string;
  steps: StepItem[];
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
        const task = state.tasksById.get(taskId);
        if (task && task.status === "running") {
          task.status = "cancelled";
          task.finishedAt = row.created_at ?? task.finishedAt;
        }
      }
    }
  }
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

  const bgMatch = /^Tool is running as a background task with task id:\s*([A-Za-z0-9._-]+\/task-\d+)/.exec(body);
  if (bgMatch) {
    const taskId = bgMatch[1].trim();
    if (state.conversationId && !taskId.startsWith(`${state.conversationId}/`)) {
      return;
    }
    const descMatch = /\nTask Description:\s*([^\n]+)/.exec(body);
    const logMatch = /\nTask logs are available at:\s*([^\s\n]+)/.exec(body);
    const rawDescription = descMatch?.[1]?.trim();
    const matchedCall = matchPendingTaskCall(state.pendingTaskCalls, rawDescription ?? "");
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
        logPath: logMatch?.[1]?.trim(),
      });
    }
    return;
  }

  const cancelMatch = /^Task\s+"([^"]+)"\s+cancelled\./.exec(body);
  if (cancelMatch) {
    const task = state.tasksById.get(cancelMatch[1]);
    if (task) {
      task.status = "cancelled";
      task.finishedAt = row.created_at ?? task.finishedAt;
    }
    return;
  }

  const statusMatch = /^Task:\s*([^\s\n]+)\s*\nStatus:\s*([A-Z_]+)/.exec(body);
  if (statusMatch) {
    const task = state.tasksById.get(statusMatch[1]);
    const reported = statusMatch[2];
    if (!task) return;
    if (reported === "COMPLETED" || reported === "DONE") {
      task.status = "completed";
      task.finishedAt = row.created_at ?? task.finishedAt;
    } else if (reported === "FAILED" || reported === "ERROR") {
      task.status = "failed";
      task.finishedAt = row.created_at ?? task.finishedAt;
    } else if (reported === "CANCELLED" || reported === "KILLED") {
      task.status = "cancelled";
      task.finishedAt = row.created_at ?? task.finishedAt;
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

    const task = state.tasksById.get(msg.sender);
    if (!task) continue;
    const exitMatch = /Command exited with code\s+(-?\d+)/.exec(msg.content);
    const finished = /finished with result:/i.test(msg.content);
    if (finished || exitMatch) {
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
