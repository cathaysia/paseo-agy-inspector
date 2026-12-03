import type {
  AgentSummary,
  StepItem,
  StepStatus,
  SubagentCallData,
  WorkflowCallData,
  WorkflowPhaseItem,
} from "./schemas";

const VALID_STATUSES: Readonly<Record<string, StepStatus>> = {
  pending: "pending",
  in_progress: "in_progress",
  done: "done",
  completed: "done",
  skipped: "skipped",
  failed: "failed",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function decodeStringArg(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      // Fall through to raw string when quotes are literal text.
    }
  }
  return value;
}

export function parseStepsValue(raw: unknown): StepItem[] {
  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) {
    const obj = asRecord(candidate);
    if (!obj || !("steps" in obj)) return [];
    return parseStepsValue(obj.steps);
  }
  const steps: StepItem[] = [];
  for (const entry of candidate) {
    const record = asRecord(entry);
    if (!record) continue;
    const title = decodeStringArg(record.title)?.trim();
    const rawStatus = decodeStringArg(record.status)?.trim().toLowerCase();
    const status = rawStatus ? VALID_STATUSES[rawStatus] : undefined;
    if (!title || !status) continue;
    steps.push({ title, status });
  }
  return steps;
}

export function parseSubagentCallInput(raw: unknown): SubagentCallData | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const role = decodeStringArg(obj.Role ?? obj.role)?.trim();
  const typeName = decodeStringArg(obj.TypeName ?? obj.typeName)?.trim();
  const prompt = decodeStringArg(obj.Prompt ?? obj.prompt)?.trim() ?? "";
  const model = decodeStringArg(obj.Model ?? obj.model)?.trim() || undefined;
  if (!role && !typeName) return null;
  return {
    role: role || typeName || "Subagent",
    typeName: typeName || "subagent",
    model,
    prompt,
  };
}

export function extractFileBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/").replace(/\/+$/, "");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export function extractWorkflowTaskId(output: unknown): string | undefined {
  let text: string | null = null;
  if (typeof output === "string") {
    text = output;
  } else {
    const obj = asRecord(output);
    if (obj) {
      for (const candidate of [obj.output, obj.text, obj.content, obj.result]) {
        if (typeof candidate === "string" && candidate.trim()) {
          text = candidate;
          break;
        }
      }
    }
  }
  if (!text) return undefined;
  const match = /background task with task id:\s*([A-Za-z0-9._-]+\/task-\d+)/i.exec(text);
  return match?.[1]?.trim() || undefined;
}

export function parseWorkflowCallInput(raw: unknown): WorkflowCallData | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const description = decodeStringArg(obj.Description ?? obj.description)?.trim();
  const script = decodeStringArg(obj.Script ?? obj.script)?.trim() || undefined;
  const scriptPath = decodeStringArg(obj.ScriptPath ?? obj.scriptPath)?.trim() || undefined;
  const cwd = decodeStringArg(obj.Cwd ?? obj.cwd)?.trim() || undefined;
  if (!description && !script && !scriptPath) return null;
  const fallbackTitle = scriptPath ? extractFileBasename(scriptPath) || "Workflow" : "Workflow";
  return {
    description: description || fallbackTitle,
    ...(script ? { script } : {}),
    ...(scriptPath ? { scriptPath } : {}),
    ...(cwd ? { cwd } : {}),
  };
}

export interface WorkflowAgentCounts {
  running: number;
  done: number;
  failed: number;
  total: number;
}

export function countWorkflowAgents(phases: readonly WorkflowPhaseItem[]): WorkflowAgentCounts {
  let running = 0;
  let done = 0;
  let failed = 0;
  let total = 0;
  for (const phase of phases) {
    for (const agent of phase.agents) {
      total += 1;
      if (agent.status === "running") running += 1;
      else if (agent.status === "done") done += 1;
      else if (agent.status === "failed") failed += 1;
    }
  }
  return { running, done, failed, total };
}

export function countCompletedSteps(steps: readonly StepItem[]): number {
  let count = 0;
  for (const step of steps) {
    if (step.status === "done") count += 1;
  }
  return count;
}

export function formatTasksPillLabel(
  summary: Pick<AgentSummary, "stepsDone" | "stepsTotal">,
): string {
  return `${summary.stepsDone}/${summary.stepsTotal} tasks`;
}

export function formatWorkflowsPillLabel(
  summary: Pick<AgentSummary, "runningWorkflows" | "totalWorkflows">,
): string {
  if (summary.runningWorkflows > 0) {
    if (summary.totalWorkflows > summary.runningWorkflows) {
      return `${summary.runningWorkflows}/${summary.totalWorkflows} workflows`;
    }
    return summary.runningWorkflows === 1
      ? "1 workflow running"
      : `${summary.runningWorkflows} workflows running`;
  }
  return summary.totalWorkflows === 1 ? "1 workflow" : `${summary.totalWorkflows} workflows`;
}

export function formatSubagentsPillLabel(
  summary: Pick<AgentSummary, "runningSubagents" | "totalSubagents">,
): string {
  if (summary.runningSubagents > 0) {
    if (summary.totalSubagents > summary.runningSubagents) {
      return `${summary.runningSubagents}/${summary.totalSubagents} subagents`;
    }
    return summary.runningSubagents === 1
      ? "1 subagent working"
      : `${summary.runningSubagents} subagents working`;
  }
  return summary.totalSubagents === 1 ? "1 subagent" : `${summary.totalSubagents} subagents`;
}

export function formatBackgroundPillLabel(
  summary: Pick<AgentSummary, "runningTasks" | "totalTasks">,
): string {
  if (summary.runningTasks > 0) {
    return summary.runningTasks === 1
      ? "1 background task"
      : `${summary.runningTasks} background tasks`;
  }
  return summary.totalTasks === 1 ? "1 bg done" : `${summary.totalTasks} bg done`;
}
