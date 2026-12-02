import { open, readFile, stat } from "node:fs/promises";
import { countCompletedSteps } from "../shared/parsers.ts";
import type { AgentInspectorSnapshot, AgentSummary, SubagentItem } from "../shared/schemas.ts";
import {
  defaultBrainRoot,
  resolveBrainPaths,
  resolveSafeFileUriPath,
} from "./session-id.ts";
import {
  type ParsedChildTranscript,
  type ParsedParentTranscript,
  parseChildSubagentTranscript,
  parseParentTranscript,
} from "./transcript-parser.ts";

interface CachedEntry<T> {
  signature: string;
  value: T;
}

const DEFAULT_TAIL_BYTES = 4096;
const FULL_LOG_TAIL_BYTES = 16384;
const MAX_CACHE_ENTRIES = 256;

async function fileSignature(filePath: string): Promise<string | null> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return null;
    return `${info.mtimeMs}:${info.size}`;
  } catch {
    return null;
  }
}

export async function readLogTail(
  filePath: string,
  maxBytes = FULL_LOG_TAIL_BYTES,
): Promise<string> {
  try {
    const handle = await open(filePath, "r");
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size === 0) return "";
      const length = Math.min(info.size, maxBytes);
      const offset = Math.max(0, info.size - length);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, offset);
      const raw = buffer.toString("utf8");
      const trimmed = offset > 0 ? raw.slice(raw.indexOf("\n") + 1) : raw;
      return normalizeTerminalLines(trimmed);
    } finally {
      await handle.close();
    }
  } catch {
    return "";
  }
}

function normalizeTerminalLines(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      return parts[parts.length - 1] ?? "";
    })
    .join("\n")
    .trimEnd();
}

export class InspectorStore {
  private readonly parentCache = new Map<string, CachedEntry<ParsedParentTranscript>>();
  private readonly childCache = new Map<string, CachedEntry<ParsedChildTranscript>>();
  private readonly brainRoot: string;

  constructor(brainRoot = defaultBrainRoot()) {
    this.brainRoot = brainRoot;
  }

  private setCache<T>(map: Map<string, CachedEntry<T>>, key: string, entry: CachedEntry<T>): void {
    if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
    map.set(key, entry);
  }

  async readParent(conversationId: string): Promise<ParsedParentTranscript | null> {
    const paths = resolveBrainPaths(conversationId, this.brainRoot);
    if (!paths) return null;
    const signature = await fileSignature(paths.transcriptPath);
    if (!signature) return null;

    const cached = this.parentCache.get(paths.transcriptPath);
    if (cached && cached.signature === signature) {
      return cached.value;
    }

    const content = await readFile(paths.transcriptPath, "utf8").catch(() => null);
    if (content === null) return null;
    const parsed = parseParentTranscript(content, conversationId);
    this.setCache(this.parentCache, paths.transcriptPath, { signature, value: parsed });
    return parsed;
  }

  private async readChild(subagent: SubagentItem): Promise<ParsedChildTranscript | null> {
    const safeFromUri = resolveSafeFileUriPath(subagent.logPath, this.brainRoot);
    const fallback = resolveBrainPaths(subagent.conversationId, this.brainRoot)?.transcriptPath;
    const transcriptPath = safeFromUri ?? fallback;
    if (!transcriptPath) return null;

    const signature = await fileSignature(transcriptPath);
    if (!signature) return null;

    const cached = this.childCache.get(transcriptPath);
    if (cached && cached.signature === signature) {
      return cached.value;
    }

    const content = await readFile(transcriptPath, "utf8").catch(() => null);
    if (content === null) return null;
    const parsed = parseChildSubagentTranscript(content);
    this.setCache(this.childCache, transcriptPath, { signature, value: parsed });
    return parsed;
  }

  async readSummary(
    agentId: string,
    workspaceId: string,
    sessionId: string | null,
  ): Promise<AgentSummary> {
    const empty: AgentSummary = {
      agentId,
      workspaceId,
      stepsDone: 0,
      stepsTotal: 0,
      activeStepTitle: null,
      runningSubagents: 0,
      totalSubagents: 0,
      runningTasks: 0,
      totalTasks: 0,
    };
    if (!sessionId) return empty;
    const parsed = await this.readParent(sessionId);
    if (!parsed) return empty;

    const activeStep = parsed.steps.find((s) => s.status === "in_progress");
    return {
      agentId,
      workspaceId,
      stepsDone: countCompletedSteps(parsed.steps),
      stepsTotal: parsed.steps.length,
      activeStepTitle: activeStep?.title ?? null,
      runningSubagents: parsed.subagents.filter((s) => s.status === "running").length,
      totalSubagents: parsed.subagents.length,
      runningTasks: parsed.backgroundTasks.filter((t) => t.status === "running").length,
      totalTasks: parsed.backgroundTasks.length,
    };
  }

  async readSnapshot(agentId: string, sessionId: string | null): Promise<AgentInspectorSnapshot> {
    const now = new Date().toISOString();
    if (!sessionId) {
      return {
        agentId,
        sessionId: null,
        steps: [],
        subagents: [],
        backgroundTasks: [],
        updatedAt: now,
      };
    }

    const parsed = await this.readParent(sessionId);
    if (!parsed) {
      return {
        agentId,
        sessionId,
        steps: [],
        subagents: [],
        backgroundTasks: [],
        updatedAt: now,
      };
    }

    const subagents = await Promise.all(
      parsed.subagents.map(async (sub): Promise<SubagentItem> => {
        const child = await this.readChild(sub);
        if (!child) return sub;
        return {
          ...sub,
          stepCount: child.stepCount,
          recentSteps: child.recentSteps,
          lastActivity: child.lastActivity ?? sub.lastActivity,
          updatedAt: child.updatedAt ?? sub.updatedAt,
          finalReply: sub.finalReply ?? child.finalReply,
        };
      }),
    );

    const backgroundTasks = await Promise.all(
      parsed.backgroundTasks.map(async (task) => {
        const safeLogPath = resolveSafeFileUriPath(task.logPath, this.brainRoot);
        if (!safeLogPath) return { ...task, logPath: undefined };
        const logTail =
          task.status === "running"
            ? await readLogTail(safeLogPath, DEFAULT_TAIL_BYTES)
            : undefined;
        return {
          ...task,
          logPath: safeLogPath,
          ...(logTail ? { logTail } : {}),
        };
      }),
    );

    return {
      agentId,
      sessionId,
      steps: parsed.steps,
      subagents,
      backgroundTasks,
      updatedAt: now,
    };
  }

  async readTaskLog(
    sessionId: string | null,
    taskId: string,
  ): Promise<{ logTail: string; logPath: string | null }> {
    if (!sessionId) return { logTail: "", logPath: null };
    const parsed = await this.readParent(sessionId);
    const task = parsed?.backgroundTasks.find((item) => item.taskId === taskId);
    const safeLogPath = resolveSafeFileUriPath(task?.logPath, this.brainRoot);
    if (!safeLogPath) return { logTail: "", logPath: null };
    const logTail = await readLogTail(safeLogPath, FULL_LOG_TAIL_BYTES);
    return { logTail, logPath: safeLogPath };
  }

  watchedPaths(snapshot: AgentInspectorSnapshot): string[] {
    const paths = new Set<string>();
    if (snapshot.sessionId) {
      const parent = resolveBrainPaths(snapshot.sessionId, this.brainRoot);
      if (parent) paths.add(parent.transcriptPath);
    }
    for (const sub of snapshot.subagents) {
      if (sub.status !== "running") continue;
      const safeFromUri = resolveSafeFileUriPath(sub.logPath, this.brainRoot);
      const fallback = resolveBrainPaths(sub.conversationId, this.brainRoot)?.transcriptPath;
      const target = safeFromUri ?? fallback;
      if (target) paths.add(target);
    }
    for (const task of snapshot.backgroundTasks) {
      if (task.status !== "running" || !task.logPath) continue;
      const safePath = resolveSafeFileUriPath(task.logPath, this.brainRoot);
      if (safePath) paths.add(safePath);
    }
    return [...paths];
  }
}
