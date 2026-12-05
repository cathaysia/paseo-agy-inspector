import type { PluginTheme } from "@getpaseo/plugin";

/** Mirrors Paseo's default app themes closely enough to judge component contrast. */
export const darkTheme: PluginTheme = {
  colors: {
    surface0: "#121214",
    surface1: "#18181b",
    surface2: "#27272a",
    border: "#2e2e33",
    foreground: "#fafafa",
    foregroundMuted: "#a1a1aa",
    accent: "#6b9fd8",
    accentForeground: "#ffffff",
    statusSuccess: "#4ade80",
    statusWarning: "#fbbf24",
    statusDanger: "#f87171",
  },
};

export const lightTheme: PluginTheme = {
  colors: {
    surface0: "#fafafa",
    surface1: "#ffffff",
    surface2: "#f4f4f5",
    border: "#e4e4e7",
    foreground: "#18181b",
    foregroundMuted: "#71717a",
    accent: "#2563eb",
    accentForeground: "#ffffff",
    statusSuccess: "#15803d",
    statusWarning: "#b45309",
    statusDanger: "#dc2626",
  },
};

export type PreviewThemeName = "dark" | "light";
