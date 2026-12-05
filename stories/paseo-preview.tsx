import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginSubscribe } from "@getpaseo/plugin/client/host";
import { PluginRpcProvider } from "@getpaseo/plugin/client/host";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { View } from "react-native";
import { setAgentSnapshot } from "../client/snapshot-store";
import { setAgentSummaries } from "../client/summary-store";
import type { AgentInspectorSnapshot, AgentSummary } from "../shared/schemas";
import type { PreviewThemeName } from "./theme";

export type { PreviewThemeName };
export type PreviewSnapshotMode = "live" | "static";

export interface PreviewFixture {
  agentId?: string;
  snapshot?: AgentInspectorSnapshot | null;
  summary?: AgentSummary | null;
}

function subscriptionHandle(cleanup: () => void) {
  const handle = (() => cleanup()) as (() => void) & {
    ready: Promise<void>;
    release(): Promise<void>;
  };
  handle.ready = Promise.resolve();
  handle.release = async () => cleanup();
  return handle;
}

const createSubscribe = (): PluginSubscribe => () => subscriptionHandle(() => {});

async function mockInvoke(method: string): Promise<unknown> {
  switch (method) {
    case "agy.inspector.task_log":
      return {
        logTail: "[workflow] stage 3/4 · agents finished\nAll checks passed.",
        logPath: "/tmp/paseo-agy-inspector/storybook.log",
      };
    case "agy.inspector.stop_task":
    case "agy.inspector.stop_subagent":
      return { ok: true, message: "Stop request sent (Storybook mock)." };
    default:
      throw new Error(`Unexpected Storybook RPC method: ${method}`);
  }
}

export interface PaseoPreviewProps {
  children: ReactNode;
  theme: PluginTheme;
  snapshotMode?: PreviewSnapshotMode;
  fixture?: PreviewFixture;
}

/**
 * Provides the tiny slice of Paseo's runtime that plugin surfaces consume.
 * Stories render the production components; only host-owned services are mocked.
 */
export function PaseoPreview({
  children,
  theme,
  snapshotMode = "live",
  fixture,
}: PaseoPreviewProps) {
  const fixtureRef = useRef(fixture);
  fixtureRef.current = fixture;

  useEffect(() => {
    const current = fixtureRef.current;
    if (current?.agentId) {
      setAgentSnapshot(current.agentId, current.snapshot ?? null);
      setAgentSummaries(current.summary ? [current.summary] : []);
    }
  }, [fixture]);

  const rpcHost = useMemo(
    () => ({
      subscribe: createSubscribe(),
      invoke: mockInvoke,
    }),
    [],
  );

  const content = (
    <View
      style={{
        padding: 24,
        backgroundColor: theme.colors.surface0,
        minHeight: 480,
      }}
    >
      {children}
    </View>
  );

  if (snapshotMode === "static") {
    return content;
  }

  return (
    <PluginRpcProvider invoke={rpcHost.invoke} subscribe={rpcHost.subscribe}>
      {content}
    </PluginRpcProvider>
  );
}
