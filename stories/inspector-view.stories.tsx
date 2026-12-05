import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { View } from "react-native";
import { InspectorView, type InspectorViewProps } from "../client/inspector-view";
import {
  idleSnapshot,
  runningSteps,
  storyAgentId,
  storySnapshot,
  storySummary,
  storyWorkspaceId,
} from "./fixtures";
import { darkTheme } from "./theme";

const meta = {
  title: "Inspector/Panel",
  component: InspectorView,
  parameters: {
    layout: "fullscreen",
    fixture: {
      agentId: storyAgentId,
      snapshot: storySnapshot,
      summary: storySummary,
    },
  },
  argTypes: {
    mode: {
      control: "inline-radio",
      options: ["panel", "popover"],
    },
    section: {
      control: "select",
      options: [undefined, "tasks", "workflows", "subagents", "background"],
    },
  },
  args: {
    agentId: storyAgentId,
    workspaceId: storyWorkspaceId,
    theme: darkTheme,
    mode: "panel",
    compact: false,
  },
} satisfies Meta<typeof InspectorView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LivePanel: Story = {
  render: (args) => (
    <View style={{ height: 760, width: 520 }}>
      <InspectorView {...args} />
    </View>
  ),
};

export const WorkflowList: Story = {
  args: {
    section: "workflows",
  },
  render: (args) => (
    <View style={{ height: 900, width: 760 }}>
      <InspectorView {...args} />
    </View>
  ),
};

export const Tasks: Story = {
  args: {
    section: "tasks",
  },
  render: (args) => (
    <View style={{ width: 390 }}>
      <InspectorView {...args} mode="popover" compact />
    </View>
  ),
};

export const Subagents: Story = {
  args: {
    section: "subagents",
  },
  render: (args) => (
    <View style={{ width: 390 }}>
      <InspectorView {...args} mode="popover" compact />
    </View>
  ),
};

export const BackgroundWork: Story = {
  args: {
    section: "background",
  },
  render: (args) => (
    <View style={{ height: 760, width: 520 }}>
      <InspectorView {...args} />
    </View>
  ),
};

export const PopoverWithClose: Story = {
  args: {
    mode: "popover",
    compact: true,
    section: "tasks",
  },
  render: function PopoverStory(args: InspectorViewProps) {
    const [open, setOpen] = useState(true);
    if (!open) {
      return (
        <View style={{ width: 390, padding: 24 }}>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen popover
          </button>
        </View>
      );
    }
    return (
      <View style={{ width: 390 }}>
        <InspectorView
          {...args}
          onClose={() => setOpen(false)}
          onPinPanel={() => console.info("[Storybook] Pin panel")}
        />
      </View>
    );
  },
};

export const EmptySession: Story = {
  args: {
    section: "tasks",
  },
  parameters: {
    fixture: {
      agentId: storyAgentId,
      snapshot: idleSnapshot,
      summary: null,
    },
  },
  render: (args) => (
    <View style={{ height: 480, width: 520 }}>
      <InspectorView {...args} />
    </View>
  ),
};

export const CompletedChecklist: Story = {
  args: {
    section: "tasks",
  },
  parameters: {
    fixture: {
      agentId: storyAgentId,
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
  render: (args) => (
    <View style={{ height: 520, width: 520 }}>
      <InspectorView {...args} />
    </View>
  ),
};
