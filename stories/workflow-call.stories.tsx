import type { Meta, StoryObj } from "@storybook/react-vite";
import { View } from "react-native";
import { AgyWorkflowCallCard } from "../client/timeline-cards";
import {
  runningWorkflow,
  storyAgentId,
  storySnapshot,
  storySummary,
} from "./fixtures";
import { hostProps } from "./card-host";

const meta = {
  title: "Cards/Timeline workflow",
  component: AgyWorkflowCallCard,
  parameters: {
    layout: "padded",
    fixture: {
      agentId: storyAgentId,
      snapshot: storySnapshot,
      summary: storySummary,
    },
  },
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-workflow-call",
      version: 1,
      data: {
        description: runningWorkflow.description,
        taskId: runningWorkflow.taskId,
        scriptPath: runningWorkflow.scriptPath,
        status: "running",
      },
    },
    layout: { compact: false, platform: "web" },
  },
} satisfies Meta<typeof AgyWorkflowCallCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Live: Story = {
  render: (args) => (
    <View style={{ width: 860 }}>
      <AgyWorkflowCallCard {...args} />
    </View>
  ),
};

export const Compact: Story = {
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-workflow-call",
      version: 1,
      data: {
        description: runningWorkflow.description,
        taskId: runningWorkflow.taskId,
        status: "running",
      },
    },
    layout: { compact: true, platform: "web" },
  },
  render: (args) => (
    <View style={{ width: 388 }}>
      <AgyWorkflowCallCard {...args} />
    </View>
  ),
};
