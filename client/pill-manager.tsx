import type {
  PluginButtonContentProps,
  PluginButtonIcon,
  PluginButtonRegistration,
  PluginClientContext,
} from "@getpaseo/plugin/client";
import type { ComponentType } from "react";
import { watchSummariesSub } from "../shared/contracts";
import {
  formatBackgroundPillLabel,
  formatSubagentsPillLabel,
  formatTasksPillLabel,
  formatWorkflowsPillLabel,
} from "../shared/parsers";
import type { AgentSummary } from "../shared/schemas";
import { type InspectorTab, InspectorView } from "./inspector-view";
import { RunningPillIcon } from "./status-indicators";
import { clearAgentSummaries, setAgentSummaries } from "./summary-store";

export const INSPECTOR_PANEL_ID = "agy-inspector";

interface PillDescriptor {
  key: string;
  id: string;
  workspaceId: string;
  agentId: string;
  section: InspectorTab;
  title: string;
  label: string;
  icon: PluginButtonIcon;
}

function buildPillDescriptors(summary: AgentSummary): PillDescriptor[] {
  const pills: PillDescriptor[] = [];

  if (summary.stepsTotal > 0) {
    const label = formatTasksPillLabel(summary);
    const hasInProgress = summary.activeStepTitle !== null;
    pills.push({
      key: `${summary.agentId}:tasks`,
      id: `agy-tasks-${summary.agentId}`,
      workspaceId: summary.workspaceId,
      agentId: summary.agentId,
      section: "tasks",
      title: summary.activeStepTitle ? `Active: ${summary.activeStepTitle}` : `Tasks (${label})`,
      label,
      icon: hasInProgress
        ? RunningPillIcon
        : summary.stepsDone === summary.stepsTotal
          ? "CircleCheck"
          : "ListChecks",
    });
  }

  if (summary.totalWorkflows > 0) {
    const label = formatWorkflowsPillLabel(summary);
    const activeTitle =
      summary.runningWorkflows > 0 && summary.activeWorkflowDescription
        ? summary.activeWorkflowPhase
          ? `${summary.activeWorkflowDescription} · Phase: ${summary.activeWorkflowPhase}`
          : `Running: ${summary.activeWorkflowDescription}`
        : summary.runningWorkflows > 0
          ? `Workflows (${summary.runningWorkflows} running / ${summary.totalWorkflows} total)`
          : `Workflows (${summary.totalWorkflows} recorded)`;
    pills.push({
      key: `${summary.agentId}:workflows`,
      id: `agy-workflows-${summary.agentId}`,
      workspaceId: summary.workspaceId,
      agentId: summary.agentId,
      section: "workflows",
      title: activeTitle,
      label,
      icon: summary.runningWorkflows > 0 ? RunningPillIcon : "Workflow",
    });
  }

  if (summary.totalSubagents > 0) {
    const label = formatSubagentsPillLabel(summary);
    pills.push({
      key: `${summary.agentId}:subagents`,
      id: `agy-subagents-${summary.agentId}`,
      workspaceId: summary.workspaceId,
      agentId: summary.agentId,
      section: "subagents",
      title: `Subagents (${summary.runningSubagents} working / ${summary.totalSubagents} total)`,
      label,
      icon: summary.runningSubagents > 0 ? RunningPillIcon : "Bot",
    });
  }

  if (summary.totalTasks > 0) {
    const label = formatBackgroundPillLabel(summary);
    pills.push({
      key: `${summary.agentId}:background`,
      id: `agy-background-${summary.agentId}`,
      workspaceId: summary.workspaceId,
      agentId: summary.agentId,
      section: "background",
      title:
        summary.runningTasks > 0
          ? `Background work (${summary.runningTasks} running / ${summary.totalTasks} total)`
          : `Background work (${summary.totalTasks} recorded)`,
      label,
      icon: summary.runningTasks > 0 ? RunningPillIcon : "Terminal",
    });
  }

  return pills;
}

export function attachComposerPills(client: PluginClientContext): () => void {
  const registrations = new Map<
    string,
    { workspaceId: string; registration: PluginButtonRegistration }
  >();

  const popoverBySection: Record<InspectorTab, ComponentType<PluginButtonContentProps>> = {
    tasks: createSectionPopover(client, "tasks"),
    workflows: createSectionPopover(client, "workflows"),
    subagents: createSectionPopover(client, "subagents"),
    background: createSectionPopover(client, "background"),
  };

  const handle = client.subscribe(watchSummariesSub, {}, ({ agents }) => {
    setAgentSummaries(agents);
    const seen = new Set<string>();

    for (const summary of agents) {
      for (const pill of buildPillDescriptors(summary)) {
        seen.add(pill.key);

        const existing = registrations.get(pill.key);
        if (existing && existing.workspaceId === pill.workspaceId) {
          existing.registration.update({
            title: pill.title,
            label: pill.label,
            icon: pill.icon,
            visible: true,
          });
          continue;
        }

        if (existing) {
          existing.registration.remove();
          registrations.delete(pill.key);
        }

        const registration = client.addComposerPill({
          id: pill.id,
          workspaceId: pill.workspaceId,
          agentId: pill.agentId,
          button: {
            title: pill.title,
            label: pill.label,
            icon: pill.icon,
            visible: true,
            behavior: {
              kind: "popover",
              Content: popoverBySection[pill.section],
            },
          },
        });
        registrations.set(pill.key, { workspaceId: pill.workspaceId, registration });
      }
    }

    for (const [key, entry] of registrations) {
      if (!seen.has(key)) {
        entry.registration.remove();
        registrations.delete(key);
      }
    }
  });

  return () => {
    handle();
    clearAgentSummaries();
    for (const entry of registrations.values()) {
      entry.registration.remove();
    }
    registrations.clear();
  };
}

function createSectionPopover(
  client: PluginClientContext,
  section: InspectorTab,
): ComponentType<PluginButtonContentProps> {
  return function SectionPopover(props: PluginButtonContentProps) {
    if (props.context !== "agent") return null;
    const { agentId, workspaceId, theme, layout, close } = props;
    return (
      <InspectorView
        agentId={agentId}
        workspaceId={workspaceId}
        theme={theme}
        mode="popover"
        compact={layout.compact}
        section={section}
        onClose={close}
        onPinPanel={() =>
          client.openPanel(INSPECTOR_PANEL_ID, {
            workspaceId,
            agentId,
            location: "explorer",
          })
        }
      />
    );
  };
}
