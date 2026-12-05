import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { View } from "react-native";
import { WorkflowCard } from "../client/workflow-card";
import type { WorkflowItem } from "../shared/schemas";
import { completedWorkflow, runningWorkflow } from "./fixtures";
import { darkTheme } from "./theme";

function WorkflowCardStory({ workflow }: { workflow: WorkflowItem }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <View style={{ width: 900 }}>
      <WorkflowCard
        workflow={workflow}
        theme={darkTheme}
        expanded={expanded}
        busy={false}
        compact={false}
        defaultViewMode="lanes"
        columnWidth={248}
        onToggle={() => setExpanded((value) => !value)}
      />
    </View>
  );
}

const meta = {
  title: "Cards/Workflow card",
  component: WorkflowCardStory,
  parameters: { layout: "padded" },
  args: { workflow: runningWorkflow },
} satisfies Meta<typeof WorkflowCardStory>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {};

export const Completed: Story = {
  args: { workflow: completedWorkflow },
};

export const Failed: Story = {
  args: {
    workflow: {
      ...completedWorkflow,
      id: "workflow-failed",
      status: "failed",
      error: "Stage 2 worker exited before returning a phase summary.",
    },
  },
};
