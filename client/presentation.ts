import type { PluginTheme } from "@getpaseo/plugin";
import { countCompletedSteps, countWorkflowAgents } from "../shared/parsers.ts";
import type {
  AgentSummary,
  StepItem,
  WorkflowCallData,
  WorkflowItem,
  WorkflowPhaseItem,
} from "../shared/schemas.ts";

// Exact Paseo `statusDotRunning` hues (`packages/app/src/styles/theme.ts`).
const DARK_RUNNING_COLOR = "#5caaf6";
const LIGHT_RUNNING_COLOR = "#268ae0";

// Paseo's `PluginPopoverSurface` caps popovers at `maxWidth={420}` with a 1px
// border on each side and 12px `PluginPopoverContent` padding (394px inner max).
const POPOVER_CONTENT_WIDTH = 388;

export function resolveInspectorContainerWidth(
  mode: "popover" | "panel",
  compact: boolean,
): number | "100%" | undefined {
  if (mode !== "popover") return undefined;
  return compact ? "100%" : POPOVER_CONTENT_WIDTH;
}

export interface WorkflowLayoutConfig {
  narrow: boolean;
  defaultViewMode: "lanes" | "list";
  columnWidth: number;
}

export function resolveWorkflowLayout(
  mode: "popover" | "panel" | "timeline",
  compact: boolean,
): WorkflowLayoutConfig {
  const narrow = compact || mode === "popover";
  return {
    narrow,
    defaultViewMode: narrow ? "list" : "lanes",
    columnWidth: narrow ? 220 : 248,
  };
}

function parseColorRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hex = /^#(?:([0-9a-fA-F]{3})|([0-9a-fA-F]{6}))$/.exec(trimmed);
  if (hex) {
    if (hex[1]) {
      const s = hex[1];
      return [
        Number.parseInt(s[0] + s[0], 16),
        Number.parseInt(s[1] + s[1], 16),
        Number.parseInt(s[2] + s[2], 16),
      ];
    }
    const full = hex[2];
    return [
      Number.parseInt(full.slice(0, 2), 16),
      Number.parseInt(full.slice(2, 4), 16),
      Number.parseInt(full.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(trimmed);
  if (!rgb) return null;
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
}

export function parseHexLuminance(color: string): number | null {
  const trimmed = color.trim();
  if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) return null;
  const rgb = parseColorRgb(trimmed);
  if (!rgb) return null;
  return 0.2126 * (rgb[0] / 255) + 0.7152 * (rgb[1] / 255) + 0.0722 * (rgb[2] / 255);
}

export function isLightSurface(theme: PluginTheme): boolean {
  const luminance = parseHexLuminance(theme.colors.surface0);
  return luminance !== null && luminance >= 0.5;
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseColorRgb(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

export function statusTint(color: string, theme: PluginTheme): string {
  return withAlpha(color, isLightSurface(theme) ? 0.12 : 0.16);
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

/**
 * Determines whether a `run_workflow` timeline card matches a workflow that is
 * still actively running in the background after the initial tool call returned.
 */
export function isLiveWorkflowCall(
  description: string,
  summary: AgentSummary | undefined,
): boolean {
  if (!summary || summary.runningWorkflows <= 0) return false;
  if (!summary.activeWorkflowDescription) return false;
  return summary.activeWorkflowDescription === description;
}

export function summarizeWorkflowMeta(workflow: WorkflowItem): string {
  const parts: string[] = [];
  const namedPhaseCount = workflow.phases.filter((phase) => phase.name.length > 0).length;
  if (workflow.status === "running" && workflow.currentPhase) {
    parts.push(`Phase: ${workflow.currentPhase}`);
  } else if (namedPhaseCount > 0) {
    parts.push(namedPhaseCount === 1 ? "1 phase" : `${namedPhaseCount} phases`);
  }

  const agents = countWorkflowAgents(workflow.phases);
  if (agents.total > 0) {
    if (agents.running > 0) {
      parts.push(
        agents.total > agents.running
          ? `${agents.running}/${agents.total} agents working`
          : agents.running === 1
            ? "1 agent working"
            : `${agents.running} agents working`,
      );
    } else {
      parts.push(`${agents.done}/${agents.total} agents`);
    }
  }

  if (workflow.taskId) {
    const shortId = workflow.taskId.split("/").pop();
    if (shortId) parts.push(shortId);
  } else {
    parts.push("Sync");
  }

  return parts.join(" · ");
}

export type WorkflowPhaseStatus = "running" | "completed" | "failed" | "cancelled" | "pending";

export function resolveWorkflowPhaseStatus(
  phase: WorkflowPhaseItem,
  index: number,
  total: number,
  workflowStatus: WorkflowItem["status"],
  currentPhase?: string,
): WorkflowPhaseStatus {
  if (phase.agents.some((agent) => agent.status === "running")) return "running";
  if (phase.agents.some((agent) => agent.status === "failed")) return "failed";
  if (workflowStatus === "running") {
    if (index === total - 1) return "running";
    if (currentPhase && phase.name && currentPhase === phase.name) return "running";
  }
  if (workflowStatus === "failed" && index === total - 1) return "failed";
  if (workflowStatus === "cancelled" && index === total - 1) return "cancelled";
  return "completed";
}

export interface WorkflowProgressSummary {
  completedStages: number;
  totalStages: number;
  progressPct: number;
}

export function computeWorkflowProgress(workflow: WorkflowItem): WorkflowProgressSummary {
  const totalStages = workflow.phases.length;
  let completedStages = 0;
  for (let i = 0; i < totalStages; i += 1) {
    const status = resolveWorkflowPhaseStatus(
      workflow.phases[i],
      i,
      totalStages,
      workflow.status,
      workflow.currentPhase,
    );
    if (status === "completed") completedStages += 1;
  }

  if (workflow.status === "completed") {
    return { completedStages, totalStages, progressPct: 100 };
  }
  if (totalStages === 0) {
    return {
      completedStages: 0,
      totalStages: 0,
      progressPct: workflow.status === "running" ? 15 : 0,
    };
  }
  const raw = Math.round((completedStages / totalStages) * 100);
  return {
    completedStages,
    totalStages,
    progressPct: workflow.status === "running" ? Math.max(12, raw) : raw,
  };
}

export function formatWorkflowElapsed(
  startedAt?: string,
  finishedAt?: string,
  nowMs = Date.now(),
): string {
  if (!startedAt) return "";
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return "";
  const endMs = finishedAt ? Date.parse(finishedAt) : nowMs;
  if (!Number.isFinite(endMs)) return "";
  const diffSec = Math.max(0, Math.round((endMs - startMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function matchWorkflowForCall(
  workflows: readonly WorkflowItem[],
  call: Pick<WorkflowCallData, "description" | "taskId" | "scriptPath" | "script">,
): WorkflowItem | undefined {
  if (call.taskId) {
    const byTaskId = workflows.find((w) => w.taskId === call.taskId);
    if (byTaskId) return byTaskId;
  }

  const byDesc = workflows.filter((w) => w.description === call.description);
  if (byDesc.length === 0) return undefined;
  if (byDesc.length === 1) return byDesc[0];

  if (call.scriptPath) {
    const byPath = byDesc.filter((w) => w.scriptPath === call.scriptPath);
    if (byPath.length > 0) {
      return [...byPath].reverse().find((w) => w.status === "running") ?? byPath[byPath.length - 1];
    }
  }
  if (call.script) {
    const byScript = byDesc.filter(
      (w) =>
        w.script !== undefined &&
        (w.script === call.script ||
          (w.script.endsWith("…") && call.script!.startsWith(w.script.slice(0, -1)))),
    );
    if (byScript.length > 0) {
      return (
        [...byScript].reverse().find((w) => w.status === "running") ??
        byScript[byScript.length - 1]
      );
    }
  }
  return [...byDesc].reverse().find((w) => w.status === "running") ?? byDesc[byDesc.length - 1];
}
