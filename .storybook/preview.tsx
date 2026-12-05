import type { Decorator, Preview } from "@storybook/react-vite";
import { withThemeByDataAttribute } from "@storybook/addon-themes";
import {
  PaseoPreview,
  type PreviewFixture,
  type PreviewSnapshotMode,
  type PreviewThemeName,
} from "../stories/paseo-preview";
import { darkTheme, lightTheme } from "../stories/theme";
import "../stories/storybook.css";

const withPaseoHost: Decorator = (Story, context) => {
  const themeName = (context.globals.theme as PreviewThemeName | undefined) ?? "dark";
  const theme = themeName === "light" ? lightTheme : darkTheme;
  const snapshotMode: PreviewSnapshotMode =
    context.parameters.snapshotMode === "static" ? "static" : "live";
  const fixture = context.parameters.fixture as PreviewFixture | undefined;

  return (
    <PaseoPreview theme={theme} snapshotMode={snapshotMode} fixture={fixture}>
      <Story />
    </PaseoPreview>
  );
};

const preview: Preview = {
  decorators: [
    withThemeByDataAttribute({
      themes: { dark: "dark", light: "light" },
      defaultTheme: "dark",
      attributeName: "data-theme",
    }),
    withPaseoHost,
  ],
  parameters: {
    layout: "centered",
    controls: {
      expanded: true,
    },
    docs: {
      toc: true,
    },
    options: {
      storySort: {
        order: ["Overview", "Inspector", "Cards", "Primitives"],
      },
    },
  },
};

export default preview;
