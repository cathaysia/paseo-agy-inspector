import type {
  WorkflowAgentItem,
  WorkflowAgentStatus,
  WorkflowPhaseItem,
  WorkflowStatus,
} from "../shared/schemas.ts";

export interface ParsedWorkflowLog {
  phases: WorkflowPhaseItem[];
  currentPhase?: string;
  output?: string;
  logPath?: string;
}

export interface ParsedSyncWorkflowResult {
  description?: string;
  parsed: ParsedWorkflowLog;
}

export interface ParsedWorkflowSystemMessage {
  status: WorkflowStatus;
  description?: string;
  parsed?: ParsedWorkflowLog;
  error?: string;
  logPath?: string;
}

const MAX_LOGS_PER_PHASE = 120;
const MAX_RESULT_PREVIEW_CHARS = 600;
const MAX_OUTPUT_CHARS = 4000;
const MAX_ERROR_CHARS = 1800;

const PHASE_LINE_RE = /^-\s+\[phase\]\s+(.+)$/;
const AGENT_LINE_WITH_ID_RE =
  /^-\s+\[agent:([^\]]+)\]\s+(.+?):\s+(running|done|completed|failed|error|cancelled|canceled)\s+\(([A-Za-z0-9][A-Za-z0-9._-]{0,127})\)(?::\s*(.*))?$/i;
const AGENT_LINE_NO_ID_RE =
  /^-\s+\[agent:([^\]]+)\]\s+(.+?):\s+(running|done|completed|failed|error|cancelled|canceled)(?::\s*(.*))?$/i;
const SYNC_COMPLETED_RE = /^Workflow(?:\s+"([^"]*)")?\s+completed\.?\s*(?:\n|$)/;
const WORKFLOW_ERROR_PREFIX_RE =
  /^(?:Encountered error in (?:step|tool) execution:\s*)?workflow execution failed/i;
const LOG_URI_LINE_RE = /^Log:\s*(file:\/\/\S+)\s*$/;

function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

function truncateTail(text: string, maxChars: number): string {
  const trimmed = text.trimEnd();
  if (trimmed.length <= maxChars) return trimmed;
  return `…${trimmed.slice(trimmed.length - (maxChars - 1))}`;
}

function normalizeAgentStatus(raw: string): WorkflowAgentStatus {
  const lower = raw.toLowerCase();
  if (lower === "running") return "running";
  if (lower === "done" || lower === "completed") return "done";
  if (lower === "cancelled" || lower === "canceled") return "cancelled";
  return "failed";
}

function parseWorkflowAgentLine(line: string): WorkflowAgentItem | null {
  const withId = AGENT_LINE_WITH_ID_RE.exec(line);
  const noId = withId ? null : AGENT_LINE_NO_ID_RE.exec(line);
  const match = withId ?? noId;
  if (!match) return null;

  const conversationId = withId ? withId[4].trim() : undefined;
  const resultRaw = (withId ? withId[5] : match[4])?.trim();
  return {
    ...(conversationId ? { conversationId } : {}),
    typeName: match[1].trim() || "self",
    role: match[2].trim() || "Worker",
    status: normalizeAgentStatus(match[3]),
    ...(resultRaw ? { resultPreview: truncateText(resultRaw, MAX_RESULT_PREVIEW_CHARS) } : {}),
    stepCount: 0,
    recentSteps: [],
  };
}

function ensurePhase(phases: WorkflowPhaseItem[], name = ""): WorkflowPhaseItem {
  const current = phases[phases.length - 1];
  if (current) return current;
  const created: WorkflowPhaseItem = { name, logs: [], agents: [] };
  phases.push(created);
  return created;
}

function appendPhaseLog(phase: WorkflowPhaseItem, message: string): void {
  phase.logs.push(message);
  if (phase.logs.length > MAX_LOGS_PER_PHASE) {
    phase.logs.shift();
  }
}

export function parseWorkflowLog(rawText: string): ParsedWorkflowLog {
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const phases: WorkflowPhaseItem[] = [];
  const outputLines: string[] = [];
  let currentPhase: string | undefined;
  let logPath: string | undefined;
  let inOutput = false;
  let lastEntryKind: "log" | "agent" | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (inOutput) {
      outputLines.push(line);
      continue;
    }

    if (!trimmed) continue;

    if (trimmed === "Logs:") {
      lastEntryKind = null;
      continue;
    }

    if (trimmed === "Output:") {
      inOutput = true;
      lastEntryKind = null;
      continue;
    }

    const logUriMatch = LOG_URI_LINE_RE.exec(trimmed);
    if (logUriMatch) {
      logPath = logUriMatch[1];
      lastEntryKind = null;
      continue;
    }

    const phaseMatch = PHASE_LINE_RE.exec(line);
    if (phaseMatch) {
      const name = phaseMatch[1].trim();
      if (name) {
        currentPhase = name;
        phases.push({ name, logs: [], agents: [] });
        lastEntryKind = null;
      }
      continue;
    }

    const agent = parseWorkflowAgentLine(line);
    if (agent) {
      const targetPhase = ensurePhase(phases);
      targetPhase.agents.push(agent);
      lastEntryKind = "agent";
      continue;
    }

    if (line.startsWith("- ")) {
      const targetPhase = ensurePhase(phases);
      appendPhaseLog(targetPhase, line.slice(2));
      lastEntryKind = "log";
      continue;
    }

    if (lastEntryKind === "log" && phases.length > 0) {
      const current = phases[phases.length - 1];
      if (current.logs.length > 0) {
        current.logs[current.logs.length - 1] = `${current.logs[current.logs.length - 1]}\n${line}`;
      }
    } else if (lastEntryKind === "agent" && phases.length > 0) {
      const current = phases[phases.length - 1];
      const lastAgent = current.agents[current.agents.length - 1];
      if (lastAgent) {
        const merged = lastAgent.resultPreview ? `${lastAgent.resultPreview}\n${line}` : line;
        lastAgent.resultPreview = truncateText(merged, MAX_RESULT_PREVIEW_CHARS);
      }
    }
  }

  // Strip a trailing `Log: file://...` line if blank lines followed it in Output.
  while (outputLines.length > 0 && outputLines[outputLines.length - 1].trim() === "") {
    outputLines.pop();
  }
  if (outputLines.length > 0) {
    const trailingLog = LOG_URI_LINE_RE.exec(outputLines[outputLines.length - 1].trim());
    if (trailingLog) {
      logPath = logPath ?? trailingLog[1];
      outputLines.pop();
    }
  }

  const outputRaw = outputLines.join("\n").trimEnd();
  return {
    phases,
    ...(currentPhase ? { currentPhase } : {}),
    ...(outputRaw ? { output: truncateTail(outputRaw, MAX_OUTPUT_CHARS) } : {}),
    ...(logPath ? { logPath } : {}),
  };
}

export function parseSyncWorkflowResult(body: string): ParsedSyncWorkflowResult | null {
  const match = SYNC_COMPLETED_RE.exec(body);
  if (!match) return null;
  const remainder = body.slice(match[0].length);
  const description = match[1]?.trim() || undefined;
  return {
    description,
    parsed: parseWorkflowLog(remainder),
  };
}

function cleanWorkflowErrorText(raw: string): { error: string; logPath?: string } {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let logPath: string | undefined;
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") {
    lines.pop();
  }
  if (lines.length > 0) {
    const logMatch = LOG_URI_LINE_RE.exec(lines[lines.length - 1].trim());
    if (logMatch) {
      logPath = logMatch[1];
      lines.pop();
    }
  }
  const cleaned = lines
    .join("\n")
    .replace(/^Encountered error in (?:step|tool) execution:\s*/i, "")
    .trim();
  return {
    error: truncateText(cleaned || raw.trim(), MAX_ERROR_CHARS),
    ...(logPath ? { logPath } : {}),
  };
}

export function extractWorkflowError(body: string, rowError?: string): string | null {
  if (rowError && /workflow execution failed/i.test(rowError)) {
    return cleanWorkflowErrorText(rowError).error;
  }
  if (WORKFLOW_ERROR_PREFIX_RE.test(body)) {
    return cleanWorkflowErrorText(body).error;
  }
  return null;
}

export function isWorkflowSystemMessageContent(content: string): boolean {
  const match = /^Task id\s+"[^"]+"\s+(?:finished|failed) with result:\s*\n([\s\S]*)$/i.exec(
    content,
  );
  if (!match) return false;
  const payload = match[1].trimStart();
  return SYNC_COMPLETED_RE.test(payload) || WORKFLOW_ERROR_PREFIX_RE.test(payload);
}

export function parseWorkflowSystemMessage(content: string): ParsedWorkflowSystemMessage | null {
  const failedMatch = /^Task id\s+"[^"]+"\s+failed with result:\s*\n([\s\S]*)$/i.exec(content);
  if (failedMatch) {
    const cleaned = cleanWorkflowErrorText(failedMatch[1]);
    return {
      status: "failed",
      error: cleaned.error,
      ...(cleaned.logPath ? { logPath: cleaned.logPath } : {}),
    };
  }

  const finishedMatch = /^Task id\s+"[^"]+"\s+finished with result:\s*\n([\s\S]*)$/i.exec(content);
  if (finishedMatch) {
    const payload = finishedMatch[1].trimStart();
    if (WORKFLOW_ERROR_PREFIX_RE.test(payload)) {
      const cleaned = cleanWorkflowErrorText(payload);
      return {
        status: "failed",
        error: cleaned.error,
        ...(cleaned.logPath ? { logPath: cleaned.logPath } : {}),
      };
    }

    const syncResult = parseSyncWorkflowResult(payload);
    if (syncResult) {
      return {
        status: "completed",
        ...(syncResult.description ? { description: syncResult.description } : {}),
        parsed: syncResult.parsed,
        ...(syncResult.parsed.logPath ? { logPath: syncResult.parsed.logPath } : {}),
      };
    }

    const parsed = parseWorkflowLog(payload);
    return {
      status: "completed",
      parsed,
      ...(parsed.logPath ? { logPath: parsed.logPath } : {}),
    };
  }

  if (/cancelled|canceled|stopped/i.test(content)) {
    return { status: "cancelled" };
  }

  return null;
}
