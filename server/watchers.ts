import { watch, type FSWatcher } from "node:fs";
import type { PaseoAgent } from "@getpaseo/client";
import type { PluginHandlerContext, PluginSubscriptionContext } from "@getpaseo/plugin/server";
import type {
  AgentInspectorSnapshot,
  AgentSummary,
  SummariesEvent,
} from "../shared/schemas";
import type { InspectorStore } from "./inspector-store";
import { extractAgyConversationId, resolveAgentSession } from "./session-id";

const SUMMARY_POLL_MS = 2000;
const DETAIL_POLL_MS = 1500;
const WATCH_DEBOUNCE_MS = 180;

interface TrackedAgyAgent {
  agentId: string;
  workspaceId: string;
  sessionId: string | null;
}

function snapshotFingerprint(snapshot: AgentInspectorSnapshot): string {
  return JSON.stringify({
    sessionId: snapshot.sessionId,
    steps: snapshot.steps,
    workflows: snapshot.workflows,
    subagents: snapshot.subagents,
    backgroundTasks: snapshot.backgroundTasks,
  });
}

function syncFileWatchers(
  watchers: Map<string, FSWatcher>,
  desiredPaths: readonly string[],
  onChange: () => void,
): void {
  const desired = new Set(desiredPaths);
  for (const [filePath, watcher] of watchers) {
    if (!desired.has(filePath)) {
      watcher.close();
      watchers.delete(filePath);
    }
  }
  for (const filePath of desired) {
    if (watchers.has(filePath)) continue;
    try {
      const watcher = watch(filePath, { persistent: false }, () => onChange());
      watcher.on("error", () => {
        watcher.close();
        watchers.delete(filePath);
      });
      watchers.set(filePath, watcher);
    } catch {
      // File may not exist on disk yet; polling will pick it up once created.
    }
  }
}

function trackAgentRecord(
  tracked: Map<string, TrackedAgyAgent>,
  agent: Pick<PaseoAgent, "id" | "provider" | "workspaceId" | "archivedAt" | "runtimeInfo">,
): void {
  if (agent.provider !== "antigravity" || agent.archivedAt || !agent.workspaceId) {
    tracked.delete(agent.id);
    return;
  }
  tracked.set(agent.id, {
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    sessionId: extractAgyConversationId(agent.runtimeInfo?.sessionId),
  });
}

export function createSummarySubscriptionHandler(store: InspectorStore) {
  return async (
    _input: Record<string, never>,
    context: PluginSubscriptionContext<SummariesEvent>,
  ): Promise<void> => {
    const tracked = new Map<string, TrackedAgyAgent>();
    let lastFingerprint = "";
    let inFlight = false;
    let dirty = false;

    const flush = async () => {
      if (context.signal.aborted) return;
      if (inFlight) {
        dirty = true;
        return;
      }
      inFlight = true;
      dirty = false;
      try {
        const summaries: AgentSummary[] = [];
        for (const entry of tracked.values()) {
          const summary = await store.readSummary(
            entry.agentId,
            entry.workspaceId,
            entry.sessionId,
          );
          summaries.push(summary);
        }
        summaries.sort((a, b) => a.agentId.localeCompare(b.agentId));
        const fingerprint = JSON.stringify(summaries);
        if (fingerprint !== lastFingerprint && !context.signal.aborted) {
          lastFingerprint = fingerprint;
          await context.push({ agents: summaries });
        }
      } finally {
        inFlight = false;
        if (dirty && !context.signal.aborted) {
          void flush();
        }
      }
    };

    const listResult = await context.paseo.agents.list({
      scope: "active",
      page: { limit: 200 },
      subscribe: {},
    });
    if (context.signal.aborted) {
      void listResult.subscription.release().catch(() => undefined);
      return;
    }
    for (const entry of listResult.entries) {
      trackAgentRecord(tracked, entry.agent);
    }
    let nextCursor = listResult.pageInfo.nextCursor;
    while (nextCursor && !context.signal.aborted) {
      const nextPage = await context.paseo.agents.list({
        scope: "active",
        page: { limit: 200, cursor: nextCursor },
      });
      for (const entry of nextPage.entries) {
        trackAgentRecord(tracked, entry.agent);
      }
      nextCursor = nextPage.pageInfo.nextCursor;
    }

    const unsubscribeUpdates = context.paseo.agents.subscribe((update) => {
      if (update.kind === "remove") {
        tracked.delete(update.agentId);
      } else {
        trackAgentRecord(tracked, update.agent);
      }
      void flush();
    });

    const interval = setInterval(() => {
      void flush();
    }, SUMMARY_POLL_MS);
    interval.unref?.();

    const cleanup = () => {
      clearInterval(interval);
      unsubscribeUpdates();
      void listResult.subscription.release().catch(() => undefined);
    };

    if (context.signal.aborted) {
      cleanup();
      return;
    }
    context.signal.addEventListener("abort", cleanup, { once: true });

    await flush();
    await new Promise<void>((resolve) => {
      if (context.signal.aborted) return resolve();
      context.signal.addEventListener("abort", () => resolve(), { once: true });
    });
  };
}

export function createDetailSubscriptionHandler(store: InspectorStore) {
  return async (
    input: { agentId: string },
    context: PluginSubscriptionContext<AgentInspectorSnapshot>,
  ): Promise<void> => {
    let resolved = await resolveAgentSession(context.paseo, input.agentId);
    let sessionId = resolved.sessionId;
    let lastFingerprint = "";
    let inFlight = false;
    let dirty = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const watchers = new Map<string, FSWatcher>();

    const scheduleFlush = () => {
      if (context.signal.aborted || debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void flush();
      }, WATCH_DEBOUNCE_MS);
    };

    const flush = async () => {
      if (context.signal.aborted) return;
      if (inFlight) {
        dirty = true;
        return;
      }
      inFlight = true;
      dirty = false;
      try {
        if (!sessionId) {
          resolved = await resolveAgentSession(context.paseo, input.agentId);
          sessionId = resolved.sessionId;
        }
        const snapshot = await store.readSnapshot(input.agentId, sessionId);
        syncFileWatchers(watchers, store.watchedPaths(snapshot), scheduleFlush);

        const fingerprint = snapshotFingerprint(snapshot);
        if (fingerprint !== lastFingerprint && !context.signal.aborted) {
          lastFingerprint = fingerprint;
          await context.push(snapshot);
        }
      } finally {
        inFlight = false;
        if (dirty && !context.signal.aborted) {
          void flush();
        }
      }
    };

    const unsubscribeAgent = context.paseo.agents.ref(input.agentId).subscribe((update) => {
      if (update.kind === "upsert" && update.agent.provider === "antigravity") {
        const nextId = extractAgyConversationId(update.agent.runtimeInfo?.sessionId);
        if (nextId && nextId !== sessionId) {
          sessionId = nextId;
        }
        scheduleFlush();
      }
    });

    const interval = setInterval(() => {
      void flush();
    }, DETAIL_POLL_MS);
    interval.unref?.();

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(interval);
      unsubscribeAgent();
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    };

    if (context.signal.aborted) {
      cleanup();
      return;
    }
    context.signal.addEventListener("abort", cleanup, { once: true });

    await flush();
    await new Promise<void>((resolve) => {
      if (context.signal.aborted) return resolve();
      context.signal.addEventListener("abort", () => resolve(), { once: true });
    });
  };
}

export function createTaskLogHandler(store: InspectorStore) {
  return async (input: { agentId: string; taskId: string }, context: PluginHandlerContext) => {
    const { sessionId } = await resolveAgentSession(context.paseo, input.agentId);
    return store.readTaskLog(sessionId, input.taskId);
  };
}

export function createStopTaskHandler(store: InspectorStore) {
  return async (input: { agentId: string; taskId: string }, context: PluginHandlerContext) => {
    const { sessionId } = await resolveAgentSession(context.paseo, input.agentId);
    const snapshot = await store.readSnapshot(input.agentId, sessionId);
    const taskTarget = snapshot.backgroundTasks.find((t) => t.taskId === input.taskId);
    const workflowTarget = snapshot.workflows.find((w) => w.taskId === input.taskId);
    const target = taskTarget ?? workflowTarget;
    if (!target || target.status !== "running") {
      return {
        ok: false,
        message: workflowTarget
          ? "Workflow is no longer running."
          : "Background task is no longer running.",
      };
    }
    const subject = workflowTarget ? "running workflow" : "running background task";
    await context.paseo.agents
      .ref(input.agentId)
      .send(
        `Please stop the ${subject} immediately by calling manage_task with Action="kill" and TaskId="${input.taskId}".`,
      );
    return {
      ok: true,
      message: workflowTarget
        ? `Requested stop for workflow ${workflowTarget.description}.`
        : `Requested stop for ${input.taskId}.`,
    };
  };
}

export function createStopSubagentHandler(store: InspectorStore) {
  return async (
    input: { agentId: string; conversationId: string },
    context: PluginHandlerContext,
  ) => {
    const { sessionId } = await resolveAgentSession(context.paseo, input.agentId);
    const snapshot = await store.readSnapshot(input.agentId, sessionId);
    const target = snapshot.subagents.find((s) => s.conversationId === input.conversationId);
    if (!target || target.status !== "running") {
      return { ok: false, message: "Subagent is no longer running." };
    }
    await context.paseo.agents
      .ref(input.agentId)
      .send(
        `Please stop the running subagent immediately by calling manage_subagents with Action="kill" and ConversationIds=["${input.conversationId}"].`,
      );
    return { ok: true, message: `Requested stop for subagent ${target.role}.` };
  };
}
