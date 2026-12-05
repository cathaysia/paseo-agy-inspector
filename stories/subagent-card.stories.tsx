import type { Meta, StoryObj } from "@storybook/react-vite";
import { View } from "react-native";
import { AgySubagentCallCard } from "../client/timeline-cards";
import { runningSubagent, storySnapshot, storySummary } from "./fixtures";
import { hostProps } from "./card-host";

const meta = {
  title: "Cards/Timeline subagent",
  component: AgySubagentCallCard,
  parameters: {
    layout: "padded",
    fixture: {
      agentId: hostProps.agentId,
      snapshot: storySnapshot,
      summary: storySummary,
    },
  },
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-subagent-call",
      version: 1,
      data: {
        role: runningSubagent.role,
        typeName: runningSubagent.typeName,
        model: runningSubagent.model,
        prompt: runningSubagent.prompt ?? "",
        status: "running",
      },
    },
  },
  render: (args) => (
    <View style={{ width: 600 }}>
      <AgySubagentCallCard {...args} />
    </View>
  ),
} satisfies Meta<typeof AgySubagentCallCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {};

export const Completed: Story = {
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-subagent-call",
      version: 1,
      data: {
        role: "parser-reviewer",
        typeName: "review",
        prompt:
          "Check parser behavior for cancelled workflows, missing logs, and rotated transcripts. Report only actionable findings.",
        status: "completed",
      },
    },
  },
};
