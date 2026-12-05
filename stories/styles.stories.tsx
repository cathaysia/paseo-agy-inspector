import type { Meta, StoryObj } from "@storybook/react-vite";
import { View } from "react-native";
import { InspectorView } from "../client/inspector-view";
import { darkTheme, lightTheme } from "./theme";
import {
  storyAgentId,
  storySnapshot,
  storySummary,
  storyWorkspaceId,
} from "./fixtures";

const meta = {
  title: "Inspector/Theme comparison",
  component: InspectorView,
  parameters: {
    layout: "fullscreen",
    fixture: {
      agentId: storyAgentId,
      snapshot: storySnapshot,
      summary: storySummary,
    },
  },
  args: {
    agentId: storyAgentId,
    workspaceId: storyWorkspaceId,
    theme: darkTheme,
    mode: "panel",
    section: "tasks",
  },
} satisfies Meta<typeof InspectorView>;

export default meta;

export const DarkAndLight: StoryObj<typeof meta> = {
  render: (args) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20, padding: 20 }}>
      <View style={{ width: 440, height: 620 }}>
        <InspectorView {...args} theme={darkTheme} />
      </View>
      <View style={{ width: 440, height: 620 }}>
        <InspectorView {...args} theme={lightTheme} />
      </View>
    </View>
  ),
};
