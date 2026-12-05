import type { Meta, StoryObj } from "@storybook/react-vite";
import { View } from "react-native";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { AgyStepListCard } from "../client/timeline-cards";
import type { StepListData } from "../shared/schemas";
import { runningSteps, storySnapshot, storySummary } from "./fixtures";
import { hostProps } from "./card-host";

function StepListStory(props: PluginTimelineItemProps<StepListData>) {
  return (
    <View style={{ width: 600 }}>
      <AgyStepListCard {...props} />
    </View>
  );
}

const meta = {
  title: "Cards/Timeline step list",
  component: StepListStory,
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
      kind: "agy-step-list",
      version: 1,
      data: { steps: runningSteps },
    },
  },
} satisfies Meta<typeof StepListStory>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {};

export const Completed: Story = {
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-step-list",
      version: 1,
      data: {
        steps: runningSteps.map((step) => ({ ...step, status: "done" as const })),
      },
    },
  },
  parameters: {
    fixture: {
      agentId: hostProps.agentId,
      snapshot: {
        ...storySnapshot,
        steps: runningSteps.map((step) => ({ ...step, status: "done" as const })),
      },
      summary: {
        ...storySummary,
        stepsDone: 5,
        activeStepTitle: null,
      },
    },
  },
};

export const Failed: Story = {
  args: {
    ...hostProps,
    item: {
      type: "plugin",
      kind: "agy-step-list",
      version: 1,
      data: {
        steps: [
          { title: "Read workflow schema", status: "done" },
          { title: "Parse nested worker output", status: "failed" },
          { title: "Publish Storybook", status: "pending" },
        ],
      },
    },
  },
};
