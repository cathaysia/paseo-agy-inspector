import { Platform } from "react-native";
import { storySnapshot, storySummary } from "./fixtures";
import { storyAgentId } from "./fixtures";
import { darkTheme } from "./theme";

export const hostProps = {
  agentId: storyAgentId,
  theme: darkTheme,
  host: { id: "storybook", label: "Storybook" },
  layout: { compact: false, platform: Platform.OS as "web" },
  timestamp: new Date("2026-12-05T10:00:00.000Z"),
};

export const storyFixture = {
  agentId: storyAgentId,
  snapshot: storySnapshot,
  summary: storySummary,
};
