import type { PluginAgentPanelProps, PluginClientContext } from "@getpaseo/plugin/client";
import { stepListDataSchema, subagentCallDataSchema } from "./shared/schemas";
import { InspectorView } from "./client/inspector-view";
import { INSPECTOR_PANEL_ID, attachComposerPills } from "./client/pill-manager";
import { AgyStepListCard, AgySubagentCallCard } from "./client/timeline-cards";
import { transformAgyToolCall } from "./client/transformers";

function AgyInspectorPanel({ params, workspaceId, theme }: PluginAgentPanelProps) {
  return (
    <InspectorView
      agentId={params.agentId}
      workspaceId={workspaceId}
      theme={theme}
      mode="panel"
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addTimelineTransformer({
      id: "agy-tool-cards",
      query: { itemType: "tool_call" },
      transform: transformAgyToolCall,
    }),
    client.addTimelineRenderer({
      kind: "agy-step-list",
      version: 1,
      schema: stepListDataSchema,
      Component: AgyStepListCard,
    }),
    client.addTimelineRenderer({
      kind: "agy-subagent-call",
      version: 1,
      schema: subagentCallDataSchema,
      Component: AgySubagentCallCard,
    }),
    client.addAgentPanel({
      id: INSPECTOR_PANEL_ID,
      title: "Antigravity Inspector",
      icon: "ListChecks",
      locations: ["explorer", "workspace"],
      Component: AgyInspectorPanel,
    }),
    client.addCommandCenterItem({
      id: "open-agy-inspector",
      title: "Antigravity Inspector: open panel",
      icon: "ListChecks",
      context: "agent",
      keywords: ["agy", "antigravity", "todo", "steps", "subagent", "background", "tasks"],
      onSelect({ openPanel }) {
        openPanel(INSPECTOR_PANEL_ID, { location: "explorer" });
      },
    }),
    attachComposerPills(client),
  ];

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
