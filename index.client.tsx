import type { PluginAgentPanelProps, PluginClientContext } from "@getpaseo/plugin/client";
import { watchAgentInspectorSub } from "./shared/contracts";
import {
  stepListDataSchema,
  subagentCallDataSchema,
  workflowCallDataSchema,
} from "./shared/schemas";
import { InspectorView } from "./client/inspector-view";
import { INSPECTOR_PANEL_ID, attachComposerPills } from "./client/pill-manager";
import { attachSnapshotSubscriber } from "./client/snapshot-store";
import {
  AgyStepListCard,
  AgySubagentCallCard,
  AgyWorkflowCallCard,
} from "./client/timeline-cards";
import { transformAgyToolCall } from "./client/transformers";

function AgyInspectorPanel({ params, workspaceId, theme, layout }: PluginAgentPanelProps) {
  return (
    <InspectorView
      agentId={params.agentId}
      workspaceId={workspaceId}
      theme={theme}
      mode="panel"
      compact={layout.compact}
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
    client.addTimelineRenderer({
      kind: "agy-workflow-call",
      version: 1,
      schema: workflowCallDataSchema,
      Component: AgyWorkflowCallCard,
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
      keywords: [
        "agy",
        "antigravity",
        "todo",
        "steps",
        "workflow",
        "workflows",
        "subagent",
        "background",
        "tasks",
      ],
      onSelect({ openPanel }) {
        openPanel(INSPECTOR_PANEL_ID, { location: "explorer" });
      },
    }),
    attachSnapshotSubscriber((agentId, onEvent) =>
      client.subscribe(watchAgentInspectorSub, { agentId }, onEvent),
    ),
    attachComposerPills(client),
  ];

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
