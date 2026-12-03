import { useSyncExternalStore } from "react";
import type { AgentSummary } from "../shared/schemas.ts";

let summariesByAgent = new Map<string, AgentSummary>();
const listeners = new Set<() => void>();

export function setAgentSummaries(agents: readonly AgentSummary[]): void {
  const next = new Map<string, AgentSummary>();
  for (const summary of agents) {
    next.set(summary.agentId, summary);
  }
  summariesByAgent = next;
  for (const listener of listeners) {
    listener();
  }
}

export function clearAgentSummaries(): void {
  if (summariesByAgent.size === 0) return;
  summariesByAgent = new Map();
  for (const listener of listeners) {
    listener();
  }
}

export function getAgentSummary(agentId: string): AgentSummary | undefined {
  return summariesByAgent.get(agentId);
}

export function subscribeAgentSummaries(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAgentSummary(agentId: string): AgentSummary | undefined {
  return useSyncExternalStore(
    subscribeAgentSummaries,
    () => summariesByAgent.get(agentId),
    () => undefined,
  );
}
