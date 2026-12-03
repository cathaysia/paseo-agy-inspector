import { open, readFile, stat } from "node:fs/promises";
import { countCompletedSteps } from "../shared/parsers.ts";
import type {
  AgentInspectorSnapshot,
  AgentSummary,
  SubagentItem,
  WorkflowAgentItem,
  WorkflowItem,
  WorkflowPhaseItem,
} from "../shared/schemas.ts";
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
import { type ParsedWorkflowLog, parseWorkflowLog } from "./workflow-parser.ts";

interface CachedEntry<T> {
  signature: string;
  value: T;
}

const DEFAULT_TAIL_BYTES = 4096;
const FULL_LOG_TAIL_BYTES = 16384;
const MAX_WORKFLOW_LOG_BYTES = 262144;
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

async function readBoundedUtf8(filePath: string, maxBytes: number): Promise<string | null> {
  try {
    const handle = await open(filePath, "r");
    try {
      const info = await handle.stat();
      if (!info.isFile()) return null;
      if (info.size === 0) return "";
      const length = Math.min(info.size, maxBytes);
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

export class InspectorStore {
  private readonly parentCache = new Map<string, CachedEntry<ParsedParentTranscript>>();
  private readonly childCache = new Map<string, CachedEntry<ParsedChildTranscript>>();
  private readonly workflowLogCache = new Map<string, CachedEntry<ParsedWorkflowLog>>();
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

  private async readChildTranscript(
    conversationId: string,
    logPath?: string,
  ): Promise<ParsedChildTranscript | null> {
    const safeFromUri = resolveSafeFileUriPath(logPath, this.brainRoot);
    const fallback = resolveBrainPaths(conversationId, this.brainRoot)?.transcriptPath;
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

  private async readWorkflowLog(logPath: string | undefined): Promise<ParsedWorkflowLog | null> {
    const safePath = resolveSafeFileUriPath(logPath, this.brainRoot);
    if (!safePath) return null;

    const signature = await fileSignature(safePath);
    if (!signature) return null;

    const cached = this.workflowLogCache.get(safePath);
    if (cached && cached.signature === signature) {
      return cached.value;
    }

    const content = await readBoundedUtf8(safePath, MAX_WORKFLOW_LOG_BYTES);
    if (content === null) return null;
    const parsed = parseWorkflowLog(content);
    this.setCache(this.workflowLogCache, safePath, { signature, value: parsed });
    return parsed;
  }

  private async enrichWorkflowAgent(
    agent: WorkflowAgentItem,
    workflowStatus: WorkflowItem["status"],
  ): Promise<WorkflowAgentItem> {
    const normalizedStatus =
      agent.status === "running" && (workflowStatus === "cancelled" || workflowStatus === "failed")
        ? "cancelled"
        : agent.status;
    const base = normalizedStatus === agent.status ? agent : { ...agent, status: normalizedStatus };
    if (!base.conversationId) return base;

    const child = await this.readChildTranscript(base.conversationId);
    if (!child) return base;
    return {
      ...base,
      stepCount: child.stepCount,
      recentSteps: child.recentSteps,
      lastActivity: child.lastActivity ?? base.lastActivity,
      updatedAt: child.updatedAt ?? base.updatedAt,
    };
  }

  private async enrichWorkflow(workflow: WorkflowItem): Promise<WorkflowItem> {
    const safeLogPath = resolveSafeFileUriPath(workflow.logPath, this.brainRoot);
    let phases = workflow.phases;
    let currentPhase = workflow.currentPhase;
    let output = workflow.output;

    if (safeLogPath && (workflow.status === "running" || phases.length === 0 || !output)) {
      const parsedLog = await this.readWorkflowLog(safeLogPath);
      if (parsedLog) {
        if (workflow.status === "running") {
          phases = parsedLog.phases;
          currentPhase = parsedLog.currentPhase ?? currentPhase;
          output = parsedLog.output ?? output;
        } else {
          if (phases.length === 0) phases = parsedLog.phases;
          currentPhase = currentPhase ?? parsedLog.currentPhase;
          output = output ?? parsedLog.output;
        }
      }
    }

    const enrichedPhases: WorkflowPhaseItem[] = await Promise.all(
      phases.map(async (phase) => ({
        ...phase,
        agents: await Promise.all(
          phase.agents.map((agent) => this.enrichWorkflowAgent(agent, workflow.status)),
        ),
      })),
    );

    return {
      ...workflow,
      phases: enrichedPhases,
      ...(currentPhase ? { currentPhase } : {}),
      ...(output ? { output } : {}),
      logPath: safeLogPath ?? undefined,
    };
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
      runningWorkflows: 0,
      totalWorkflows: 0,
      activeWorkflowDescription: null,
      activeWorkflowPhase: null,
      runningSubagents: 0,
      totalSubagents: 0,
      runningTasks: 0,
      totalTasks: 0,
    };
    if (!sessionId) return empty;
    const parsed = await this.readParent(sessionId);
    if (!parsed) return empty;

    const activeStep = parsed.steps.find((s) => s.status === "in_progress");
    const runningWorkflows = parsed.workflows.filter((w) => w.status === "running");
    const activeWorkflow = runningWorkflows[runningWorkflows.length - 1];
    let activeWorkflowPhase = activeWorkflow?.currentPhase ?? null;
    if (activeWorkflow?.logPath) {
      const liveLog = await this.readWorkflowLog(activeWorkflow.logPath);
      if (liveLog?.currentPhase) {
        activeWorkflowPhase = liveLog.currentPhase;
      }
    }

    return {
      agentId,
      workspaceId,
      stepsDone: countCompletedSteps(parsed.steps),
      stepsTotal: parsed.steps.length,
      activeStepTitle: activeStep?.title ?? null,
      runningWorkflows: runningWorkflows.length,
      totalWorkflows: parsed.workflows.length,
      activeWorkflowDescription: activeWorkflow?.description ?? null,
      activeWorkflowPhase,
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
        workflows: [],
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
        workflows: [],
        subagents: [],
        backgroundTasks: [],
        updatedAt: now,
      };
    }

    const [workflows, subagents, backgroundTasks] = await Promise.all([
      Promise.all(parsed.workflows.map((wf) => this.enrichWorkflow(wf))),
      Promise.all(
        parsed.subagents.map(async (sub): Promise<SubagentItem> => {
          const child = await this.readChildTranscript(sub.conversationId, sub.logPath);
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
      ),
      Promise.all(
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
      ),
    ]);

    return {
      agentId,
      sessionId,
      steps: parsed.steps,
      workflows,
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
    const rawLogPath =
      parsed?.backgroundTasks.find((item) => item.taskId === taskId)?.logPath ??
      parsed?.workflows.find((item) => item.taskId === taskId)?.logPath;
    const safeLogPath = resolveSafeFileUriPath(rawLogPath, this.brainRoot);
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
    for (const wf of snapshot.workflows) {
      if (wf.status !== "running") continue;
      if (wf.logPath) {
        const safePath = resolveSafeFileUriPath(wf.logPath, this.brainRoot);
        if (safePath) paths.add(safePath);
      }
      for (const phase of wf.phases) {
        for (const agent of phase.agents) {
          if (agent.status !== "running" || !agent.conversationId) continue;
          const target = resolveBrainPaths(agent.conversationId, this.brainRoot)?.transcriptPath;
          if (target) paths.add(target);
        }
      }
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
