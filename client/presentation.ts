import type { PluginTheme } from "@getpaseo/plugin";
import { countCompletedSteps } from "../shared/parsers.ts";
import type { AgentSummary, StepItem } from "../shared/schemas.ts";

// Exact Paseo `statusDotRunning` hues (`packages/app/src/styles/theme.ts`).
const DARK_RUNNING_COLOR = "#5caaf6";
const LIGHT_RUNNING_COLOR = "#268ae0";

export function parseHexLuminance(color: string): number | null {
  const trimmed = color.trim();
  const match = /^#(?:([0-9a-fA-F]{3})|([0-9a-fA-F]{6}))$/.exec(trimmed);
  if (!match) return null;

  let r: number;
  let g: number;
  let b: number;
  if (match[1]) {
    const short = match[1];
    r = Number.parseInt(short[0] + short[0], 16) / 255;
    g = Number.parseInt(short[1] + short[1], 16) / 255;
    b = Number.parseInt(short[2] + short[2], 16) / 255;
  } else {
    const full = match[2];
    r = Number.parseInt(full.slice(0, 2), 16) / 255;
    g = Number.parseInt(full.slice(2, 4), 16) / 255;
    b = Number.parseInt(full.slice(4, 6), 16) / 255;
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Resolves Paseo's blue running-indicator color for the active theme appearance,
 * falling back to `theme.colors.accent` if `surface0` is not a hex color.
 */
export function resolveRunningColor(theme: PluginTheme): string {
  const luminance = parseHexLuminance(theme.colors.surface0);
  if (luminance === null) return theme.colors.accent;
  return luminance >= 0.5 ? LIGHT_RUNNING_COLOR : DARK_RUNNING_COLOR;
}

export interface StepListSummary {
  doneCount: number;
  totalCount: number;
  inProgressSteps: StepItem[];
  hasFailed: boolean;
  allDone: boolean;
  label: string;
  secondaryLabel?: string;
}

export function summarizeStepList(steps: readonly StepItem[]): StepListSummary {
  const doneCount = countCompletedSteps(steps);
  const totalCount = steps.length;
  const inProgressSteps = steps.filter((step) => step.status === "in_progress");
  const failedStep = steps.find((step) => step.status === "failed");
  const hasFailed = failedStep !== undefined;
  const allDone = totalCount > 0 && doneCount === totalCount;

  if (inProgressSteps.length > 0) {
    const secondary =
      inProgressSteps.length === 1
        ? inProgressSteps[0].title
        : `${inProgressSteps[0].title} (+${inProgressSteps.length - 1})`;
    return {
      doneCount,
      totalCount,
      inProgressSteps,
      hasFailed,
      allDone,
      label: `Tasks ${doneCount}/${totalCount}`,
      secondaryLabel: secondary,
    };
  }

  if (allDone) {
    return {
      doneCount,
      totalCount,
      inProgressSteps,
      hasFailed,
      allDone,
      label: `Completed ${doneCount}/${totalCount} tasks`,
    };
  }

  if (failedStep) {
    return {
      doneCount,
      totalCount,
      inProgressSteps,
      hasFailed,
      allDone,
      label: `Tasks ${doneCount}/${totalCount}`,
      secondaryLabel: failedStep.title,
    };
  }

  if (totalCount === 0) {
    return {
      doneCount: 0,
      totalCount: 0,
      inProgressSteps: [],
      hasFailed: false,
      allDone: false,
      label: "No tasks",
    };
  }

  const nextPending = steps.find((step) => step.status === "pending");
  return {
    doneCount,
    totalCount,
    inProgressSteps,
    hasFailed,
    allDone,
    label: doneCount === 0 ? `Created ${totalCount} tasks` : `Tasks ${doneCount}/${totalCount}`,
    secondaryLabel: nextPending?.title,
  };
}

/**
 * Determines whether a historical `update_steps` timeline snapshot still matches
 * the agent's live in-progress checklist so finished snapshots do not keep spinning.
 */
export function isLiveInProgressSnapshot(
  steps: readonly StepItem[],
  summary: AgentSummary | undefined,
): boolean {
  const hasInProgress = steps.some((step) => step.status === "in_progress");
  if (!hasInProgress) return false;
  if (!summary) return false;
  if (!summary.activeStepTitle) return false;
  if (summary.stepsTotal !== steps.length) return false;
  if (summary.stepsDone !== countCompletedSteps(steps)) return false;
  return steps.some(
    (step) => step.status === "in_progress" && step.title === summary.activeStepTitle,
  );
}
