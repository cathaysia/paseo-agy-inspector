import { useCallback, useSyncExternalStore } from "react";
import type { AgentInspectorSnapshot } from "../shared/schemas.ts";

export type SnapshotSubscriber = (
  agentId: string,
  onEvent: (snapshot: AgentInspectorSnapshot) => void,
) => () => void;

interface SnapshotEntry {
  snapshot: AgentInspectorSnapshot | null;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
}

let activeSubscriber: SnapshotSubscriber | null = null;
const entries = new Map<string, SnapshotEntry>();

function notifyEntry(entry: SnapshotEntry): void {
  for (const listener of entry.listeners) {
    listener();
  }
}

function startEntrySubscription(agentId: string, entry: SnapshotEntry): void {
  if (!activeSubscriber || entry.unsubscribe || entry.listeners.size === 0) return;
  entry.unsubscribe = activeSubscriber(agentId, (snapshot) => {
    const current = entries.get(agentId);
    if (!current || current !== entry) return;
    current.snapshot = snapshot;
    notifyEntry(current);
  });
}

export function attachSnapshotSubscriber(subscriber: SnapshotSubscriber): () => void {
  activeSubscriber = subscriber;
  for (const [agentId, entry] of entries) {
    startEntrySubscription(agentId, entry);
  }

  return () => {
    if (activeSubscriber === subscriber) {
      activeSubscriber = null;
    }
    for (const entry of entries.values()) {
      entry.unsubscribe?.();
      entry.unsubscribe = null;
      entry.snapshot = null;
    }
    entries.clear();
  };
}

export function getAgentSnapshot(agentId: string): AgentInspectorSnapshot | null {
  return entries.get(agentId)?.snapshot ?? null;
}

export function setAgentSnapshot(
  agentId: string,
  snapshot: AgentInspectorSnapshot | null,
): void {
  if (!agentId) return;
  let entry = entries.get(agentId);
  if (!entry) {
    entry = { snapshot: null, listeners: new Set(), unsubscribe: null };
    entries.set(agentId, entry);
  }
  entry.snapshot = snapshot;
  notifyEntry(entry);
}

export function subscribeAgentSnapshot(agentId: string, listener: () => void): () => void {
  if (!agentId) return () => {};
  let entry = entries.get(agentId);
  if (!entry) {
    entry = { snapshot: null, listeners: new Set(), unsubscribe: null };
    entries.set(agentId, entry);
  }
  entry.listeners.add(listener);
  startEntrySubscription(agentId, entry);

  return () => {
    const current = entries.get(agentId);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      current.unsubscribe?.();
      current.unsubscribe = null;
      entries.delete(agentId);
    }
  };
}

export function useAgentSnapshot(agentId: string): AgentInspectorSnapshot | null {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeAgentSnapshot(agentId, onStoreChange),
    [agentId],
  );
  const getSnapshot = useCallback(() => getAgentSnapshot(agentId), [agentId]);
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}
