import type { Meta, StoryObj } from "@storybook/react-vite";
import { View } from "react-native";
import {
  RunningPillIcon,
  StatusRing,
  TaskListRow,
} from "../client/status-indicators";
import { StageViewToggle, WorkflowStatusPill } from "../client/workflow-swimlanes";
import type { StepItem } from "../shared/schemas";
import { darkTheme } from "./theme";

function StatusRingGallery() {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 24,
        padding: 24,
        backgroundColor: darkTheme.colors.surface0,
        borderRadius: 12,
      }}
    >
      <StatusRing color="#5caaf6" />
      <StatusRing color="#5caaf6" ringSize={16} frameSize={24} />
      <StatusRing color="#4ade80" ringSize={24} frameSize={32} />
    </View>
  );
}

const primitivesMeta = {
  title: "Primitives/Status",
  component: StatusRingGallery,
} satisfies Meta<typeof StatusRingGallery>;

export default primitivesMeta;

export const StatusRings: StoryObj<typeof primitivesMeta> = {
  render: () => <StatusRingGallery />,
};

export const ComposerPillIcon: StoryObj<typeof primitivesMeta> = {
  render: () => (
    <View style={{ padding: 24, backgroundColor: darkTheme.colors.surface0 }}>
      <RunningPillIcon
        size={16}
        color={darkTheme.colors.foreground}
        theme={darkTheme}
        host={{ id: "storybook", label: "Storybook" }}
        layout={{ compact: false, platform: "web" }}
        context="agent"
        workspaceId="ws-storybook"
        agentId="agy-agent-storybook"
      />
    </View>
  ),
};

const steps: StepItem[] = [
  { title: "Completed task", status: "done" },
  { title: "Currently running task", status: "in_progress" },
  { title: "Pending task", status: "pending" },
  { title: "Skipped task", status: "skipped" },
  { title: "Failed task", status: "failed" },
];

export const TaskRows: StoryObj<typeof primitivesMeta> = {
  render: () => (
    <View
      style={{
        width: 360,
        gap: 10,
        padding: 20,
        backgroundColor: darkTheme.colors.surface0,
        borderRadius: 12,
      }}
    >
      {steps.map((step) => (
        <TaskListRow key={step.title} step={step} theme={darkTheme} />
      ))}
    </View>
  ),
};

function WorkflowChips() {
  return (
    <View
      style={{
        padding: 24,
        gap: 16,
        backgroundColor: darkTheme.colors.surface0,
        borderRadius: 12,
      }}
    >
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <WorkflowStatusPill theme={darkTheme} status="running" />
        <WorkflowStatusPill theme={darkTheme} status="completed" />
        <WorkflowStatusPill theme={darkTheme} status="failed" />
        <WorkflowStatusPill theme={darkTheme} status="cancelled" />
        <WorkflowStatusPill theme={darkTheme} status="pending" />
      </View>
      <StageViewToggle theme={darkTheme} mode="lanes" onChange={() => {}} />
    </View>
  );
}

export const WorkflowChipsStory: StoryObj<typeof primitivesMeta> = {
  name: "Workflow status & view toggle",
  render: () => <WorkflowChips />,
};
