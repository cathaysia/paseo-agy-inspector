import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  computeWorkflowProgress,
  formatWorkflowElapsed,
  isLiveInProgressSnapshot,
  isLiveWorkflowCall,
  matchWorkflowForCall,
  parseHexLuminance,
  resolveInspectorContainerWidth,
  resolveRunningColor,
  resolveWorkflowLayout,
  resolveWorkflowPhaseStatus,
  statusTint,
  summarizeStepList,
  summarizeWorkflowMeta,
  withAlpha,
} from "../client/presentation.ts";
import {
  attachSnapshotSubscriber,
  getAgentSnapshot,
  subscribeAgentSnapshot,
} from "../client/snapshot-store.ts";
import {
  clearAgentSummaries,
  getAgentSummary,
  setAgentSummaries,
  subscribeAgentSummaries,
} from "../client/summary-store.ts";
import type { AgentInspectorSnapshot, AgentSummary, WorkflowItem } from "../shared/schemas.ts";

function makeTheme(surface0: string, accent = "#20744A"): PluginTheme {
  return {
    colors: {
      surface0,
      surface1: surface0,
      surface2: surface0,
      border: "#27272a",
      foreground: "#fafafa",
      foregroundMuted: "#a1a1aa",
      accent,
      accentForeground: "#ffffff",
      statusSuccess: "#22c55e",
      statusWarning: "#f59e0b",
      statusDanger: "#ef4444",
    },
  };
}

function makeSummary(overrides: Partial<AgentSummary> = {}): AgentSummary {
  return {
    agentId: "agent-1",
    workspaceId: "ws-1",
    stepsDone: 1,
    stepsTotal: 3,
    activeStepTitle: "Build spinner",
    runningWorkflows: 0,
    totalWorkflows: 0,
    activeWorkflowDescription: null,
    activeWorkflowPhase: null,
    runningSubagents: 0,
    totalSubagents: 0,
    runningTasks: 0,
    totalTasks: 0,
    ...overrides,
  };
}

describe("client presentation helpers", () => {
  it("parses 3-digit and 6-digit hex colors with Rec. 709 weights and rejects non-hex strings", () => {
    assert.equal(parseHexLuminance("#000"), 0);
    assert.equal(parseHexLuminance("#fff"), 1);
    assert.equal(parseHexLuminance("#ffffff"), 1);

    assert.equal(parseHexLuminance("#f00"), 0.2126);
    assert.equal(parseHexLuminance("#0f0"), 0.7152);
    assert.equal(parseHexLuminance("#00f"), 0.0722);
    assert.equal(parseHexLuminance("#FF0000"), 0.2126);
    assert.equal(parseHexLuminance("#00ff00"), 0.7152);
    assert.equal(parseHexLuminance("#0000FF"), 0.0722);

    const trimmedDark = parseHexLuminance(" #121214 ");
    assert.notEqual(trimmedDark, null);
    assert.ok(Math.abs(trimmedDark! - 0.0711545) < 1e-6);

    const mixedCase = parseHexLuminance("#AbCdEf");
    assert.notEqual(mixedCase, null);
    assert.ok(Math.abs(mixedCase! - 0.7852016) < 1e-6);

    assert.equal(parseHexLuminance(""), null);
    assert.equal(parseHexLuminance("#"), null);
    assert.equal(parseHexLuminance("ffffff"), null);
    assert.equal(parseHexLuminance("rgb(0, 0, 0)"), null);
    assert.equal(parseHexLuminance("var(--surface0)"), null);
    assert.equal(parseHexLuminance("#12345"), null);
    assert.equal(parseHexLuminance("#ffff"), null);
    assert.equal(parseHexLuminance("#ffffffff"), null);
    assert.equal(parseHexLuminance("#ggg"), null);
  });

  it("resolves Paseo running status blue across luminance boundaries with accent fallback", () => {
    assert.equal(resolveRunningColor(makeTheme("#121214")), "#5caaf6");
    assert.equal(resolveRunningColor(makeTheme("#000000")), "#5caaf6");
    assert.equal(resolveRunningColor(makeTheme("#7f7f7f")), "#5caaf6");
    assert.equal(resolveRunningColor(makeTheme("#ff0000")), "#5caaf6");

    assert.equal(resolveRunningColor(makeTheme("#808080")), "#268ae0");
    assert.equal(resolveRunningColor(makeTheme("#00ff00")), "#268ae0");
    assert.equal(resolveRunningColor(makeTheme("#ffffff")), "#268ae0");
    assert.equal(resolveRunningColor(makeTheme("#f4f4f5")), "#268ae0");

    assert.equal(resolveRunningColor(makeTheme("transparent", "#d97757")), "#d97757");
    assert.equal(resolveRunningColor(makeTheme("", "#d97757")), "#d97757");
  });

  it("summarizes step lists across empty, in-progress, completed, failed, skipped, and pending states", () => {
    assert.deepEqual(summarizeStepList([]), {
      doneCount: 0,
      totalCount: 0,
      inProgressSteps: [],
      hasFailed: false,
      allDone: false,
      label: "No tasks",
    });

    assert.deepEqual(
      summarizeStepList([
        { title: "Read files", status: "done" },
        { title: "Build spinner", status: "in_progress" },
        { title: "Run tests", status: "pending" },
      ]),
      {
        doneCount: 1,
        totalCount: 3,
        inProgressSteps: [{ title: "Build spinner", status: "in_progress" }],
        hasFailed: false,
        allDone: false,
        label: "Tasks 1/3",
        secondaryLabel: "Build spinner",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Task A", status: "in_progress" },
        { title: "Task B", status: "in_progress" },
        { title: "Task C", status: "pending" },
      ]),
      {
        doneCount: 0,
        totalCount: 3,
        inProgressSteps: [
          { title: "Task A", status: "in_progress" },
          { title: "Task B", status: "in_progress" },
        ],
        hasFailed: false,
        allDone: false,
        label: "Tasks 0/3",
        secondaryLabel: "Task A (+1)",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Step 1", status: "done" },
        { title: "Step 2", status: "done" },
      ]),
      {
        doneCount: 2,
        totalCount: 2,
        inProgressSteps: [],
        hasFailed: false,
        allDone: true,
        label: "Completed 2/2 tasks",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Broken step", status: "failed" },
        { title: "Active retry", status: "in_progress" },
      ]),
      {
        doneCount: 0,
        totalCount: 2,
        inProgressSteps: [{ title: "Active retry", status: "in_progress" }],
        hasFailed: true,
        allDone: false,
        label: "Tasks 0/2",
        secondaryLabel: "Active retry",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Broken step", status: "failed" },
        { title: "Later step", status: "pending" },
      ]),
      {
        doneCount: 0,
        totalCount: 2,
        inProgressSteps: [],
        hasFailed: true,
        allDone: false,
        label: "Tasks 0/2",
        secondaryLabel: "Broken step",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Done step", status: "done" },
        { title: "Optional step", status: "skipped" },
      ]),
      {
        doneCount: 1,
        totalCount: 2,
        inProgressSteps: [],
        hasFailed: false,
        allDone: false,
        label: "Tasks 1/2",
        secondaryLabel: undefined,
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "First step", status: "pending" },
        { title: "Second step", status: "pending" },
      ]),
      {
        doneCount: 0,
        totalCount: 2,
        inProgressSteps: [],
        hasFailed: false,
        allDone: false,
        label: "Created 2 tasks",
        secondaryLabel: "First step",
      },
    );

    assert.deepEqual(
      summarizeStepList([
        { title: "Done step", status: "done" },
        { title: "Next step", status: "pending" },
      ]),
      {
        doneCount: 1,
        totalCount: 2,
        inProgressSteps: [],
        hasFailed: false,
        allDone: false,
        label: "Tasks 1/2",
        secondaryLabel: "Next step",
      },
    );
  });

  it("isolates each guard in isLiveInProgressSnapshot", () => {
    const liveSteps = [
      { title: "Read files", status: "done" as const },
      { title: "Build spinner", status: "in_progress" as const },
      { title: "Run tests", status: "pending" as const },
    ];
    const summary = makeSummary();

    assert.equal(isLiveInProgressSnapshot(liveSteps, summary), true);
    assert.equal(isLiveInProgressSnapshot([], makeSummary({ stepsTotal: 0, stepsDone: 0 })), false);
    assert.equal(isLiveInProgressSnapshot(liveSteps, undefined), false);
    assert.equal(
      isLiveInProgressSnapshot(liveSteps, makeSummary({ activeStepTitle: null })),
      false,
    );
    assert.equal(
      isLiveInProgressSnapshot(liveSteps, makeSummary({ activeStepTitle: "" })),
      false,
    );
    assert.equal(isLiveInProgressSnapshot(liveSteps, makeSummary({ stepsTotal: 4 })), false);
    assert.equal(isLiveInProgressSnapshot(liveSteps, makeSummary({ stepsDone: 2 })), false);
    assert.equal(
      isLiveInProgressSnapshot(liveSteps, makeSummary({ activeStepTitle: "Run tests" })),
      false,
    );
    assert.equal(
      isLiveInProgressSnapshot(liveSteps, makeSummary({ activeStepTitle: "Other task" })),
      false,
    );

    const completedSteps = liveSteps.map((step) => ({ ...step, status: "done" as const }));
    assert.equal(isLiveInProgressSnapshot(completedSteps, summary), false);

    assert.equal(
      isLiveInProgressSnapshot(
        [
          { title: "Read files", status: "done" },
          { title: "Step A", status: "in_progress" },
          { title: "Build spinner", status: "in_progress" },
        ],
        makeSummary({ stepsTotal: 3, stepsDone: 1, activeStepTitle: "Build spinner" }),
      ),
      true,
    );
  });

  it("matches live workflow calls and formats workflow metadata summaries", () => {
    assert.equal(isLiveWorkflowCall("Audit", undefined), false);
    assert.equal(
      isLiveWorkflowCall("Audit", makeSummary({ runningWorkflows: 0, activeWorkflowDescription: "Audit" })),
      false,
    );
    assert.equal(
      isLiveWorkflowCall("Audit", makeSummary({ runningWorkflows: 1, activeWorkflowDescription: null })),
      false,
    );
    assert.equal(
      isLiveWorkflowCall(
        "Audit",
        makeSummary({ runningWorkflows: 1, activeWorkflowDescription: "Other" }),
      ),
      false,
    );
    assert.equal(
      isLiveWorkflowCall(
        "Audit",
        makeSummary({
          runningWorkflows: 1,
          totalWorkflows: 1,
          activeWorkflowDescription: "Audit",
          activeWorkflowPhase: "Review",
        }),
      ),
      true,
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "conv/task-7",
        taskId: "conv/task-7",
        description: "Audit",
        status: "running",
        currentPhase: "Review",
        phases: [
          {
            name: "Review",
            logs: [],
            agents: [
              { role: "A", typeName: "self", status: "running", stepCount: 1, recentSteps: [] },
              { role: "B", typeName: "self", status: "done", stepCount: 2, recentSteps: [] },
            ],
          },
        ],
      }),
      "Phase: Review · 1/2 agents working · task-7",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "step-4",
        description: "Quick check",
        status: "completed",
        currentPhase: "Test",
        phases: [
          { name: "", logs: ["init"], agents: [] },
          { name: "Build", logs: ["ok"], agents: [] },
          {
            name: "Test",
            logs: [],
            agents: [
              { role: "Runner", typeName: "self", status: "done", stepCount: 1, recentSteps: [] },
            ],
          },
        ],
      }),
      "2 phases · 1/1 agents · Sync",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "step-5",
        description: "Single phase",
        status: "completed",
        phases: [{ name: "Build", logs: ["ok"], agents: [] }],
      }),
      "1 phase · Sync",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "conv/task-8",
        taskId: "conv/task-8",
        description: "No phase yet",
        status: "running",
        phases: [
          {
            name: "",
            logs: [],
            agents: [
              { role: "Solo", typeName: "self", status: "running", stepCount: 0, recentSteps: [] },
            ],
          },
        ],
      }),
      "1 agent working · task-8",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "conv/task-9",
        taskId: "conv/task-9",
        description: "Parallel",
        status: "running",
        currentPhase: "Audit",
        phases: [
          {
            name: "Audit",
            logs: [],
            agents: [
              { role: "A", typeName: "self", status: "running", stepCount: 0, recentSteps: [] },
              { role: "B", typeName: "self", status: "running", stepCount: 0, recentSteps: [] },
            ],
          },
        ],
      }),
      "Phase: Audit · 2 agents working · task-9",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "conv/task-10",
        taskId: "conv/task-10",
        description: "Broken",
        status: "failed",
        currentPhase: "Lint",
        phases: [
          {
            name: "Lint",
            logs: [],
            agents: [
              { role: "A", typeName: "self", status: "failed", stepCount: 1, recentSteps: [] },
              { role: "B", typeName: "self", status: "cancelled", stepCount: 0, recentSteps: [] },
            ],
          },
        ],
      }),
      "1 phase · 0/2 agents · task-10",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "step-6",
        description: "Empty sync",
        status: "completed",
        phases: [],
      }),
      "Sync",
    );

    assert.equal(
      summarizeWorkflowMeta({
        id: "conv/",
        taskId: "conv/",
        description: "Trailing slash task",
        status: "completed",
        phases: [],
      }),
      "",
    );
  });

  it("computes alpha colors and light/dark status tints", () => {
    assert.equal(withAlpha("#5caaf6", 0.4), "rgba(92, 170, 246, 0.4)");
    assert.equal(withAlpha("#0f0", 0.25), "rgba(0, 255, 0, 0.25)");
    assert.equal(withAlpha("rgb(10, 20, 30)", 0.5), "rgba(10, 20, 30, 0.5)");
    assert.equal(withAlpha("rgba(10, 20, 30, 0.9)", 0.25), "rgba(10, 20, 30, 0.25)");
    assert.equal(withAlpha("var(--accent)", 0.5), "var(--accent)");
    assert.equal(statusTint("#5caaf6", makeTheme("#121214")), "rgba(92, 170, 246, 0.16)");
    assert.equal(statusTint("#268ae0", makeTheme("#ffffff")), "rgba(38, 138, 224, 0.12)");
    assert.equal(statusTint("#5caaf6", makeTheme("var(--surface0)")), "rgba(92, 170, 246, 0.16)");
  });

  it("resolves workflow phase status and progress across running, failed, cancelled, and completed states", () => {
    const runningWf: WorkflowItem = {
      id: "conv/task-1",
      taskId: "conv/task-1",
      description: "Audit",
      scriptPath: "/repo/a.py",
      status: "running",
      currentPhase: "Review",
      phases: [
        { name: "Discover", logs: ["found 2"], agents: [] },
        {
          name: "Review",
          logs: [],
          agents: [
            { role: "W1", typeName: "self", status: "running", stepCount: 1, recentSteps: [] },
          ],
        },
      ],
    };

    // Earlier non-current phase without running/failed agents -> completed.
    assert.equal(
      resolveWorkflowPhaseStatus(runningWf.phases[0], 0, 2, "running", "Review"),
      "completed",
    );
    // Last phase of running workflow with NO running agents exercises index === total - 1.
    assert.equal(
      resolveWorkflowPhaseStatus({ name: "Tail", logs: [], agents: [] }, 1, 2, "running"),
      "running",
    );
    // Non-last phase matching currentPhase with NO running agents exercises currentPhase match.
    assert.equal(
      resolveWorkflowPhaseStatus(
        { name: "Discover", logs: [], agents: [] },
        0,
        2,
        "running",
        "Discover",
      ),
      "running",
    );
    // Running agent takes precedence over failed agent in the same phase.
    assert.equal(
      resolveWorkflowPhaseStatus(
        {
          name: "Review",
          logs: [],
          agents: [
            { role: "W1", typeName: "self", status: "failed", stepCount: 1, recentSteps: [] },
            { role: "W2", typeName: "self", status: "running", stepCount: 1, recentSteps: [] },
          ],
        },
        0,
        2,
        "completed",
      ),
      "running",
    );
    assert.equal(
      resolveWorkflowPhaseStatus(
        {
          name: "Verify",
          logs: [],
          agents: [{ role: "W2", typeName: "self", status: "failed", stepCount: 1, recentSteps: [] }],
        },
        0,
        2,
        "completed",
      ),
      "failed",
    );
    // Non-last vs last phases of failed/cancelled workflows.
    assert.equal(
      resolveWorkflowPhaseStatus({ name: "Earlier", logs: [], agents: [] }, 0, 2, "failed"),
      "completed",
    );
    assert.equal(
      resolveWorkflowPhaseStatus({ name: "Last", logs: [], agents: [] }, 1, 2, "failed"),
      "failed",
    );
    assert.equal(
      resolveWorkflowPhaseStatus({ name: "Earlier", logs: [], agents: [] }, 0, 2, "cancelled"),
      "completed",
    );
    assert.equal(
      resolveWorkflowPhaseStatus({ name: "Last", logs: [], agents: [] }, 1, 2, "cancelled"),
      "cancelled",
    );

    assert.deepEqual(computeWorkflowProgress(runningWf), {
      completedStages: 1,
      totalStages: 2,
      progressPct: 50,
    });
    const completedAllPhasesWf: WorkflowItem = {
      ...runningWf,
      status: "completed",
      phases: [
        runningWf.phases[0],
        {
          ...runningWf.phases[1],
          agents: [{ ...runningWf.phases[1].agents[0], status: "done" }],
        },
      ],
    };
    assert.deepEqual(computeWorkflowProgress(completedAllPhasesWf), {
      completedStages: 2,
      totalStages: 2,
      progressPct: 100,
    });
    // Running workflow with 0 completed stages floors at 12%; empty running floors at 15%.
    assert.deepEqual(
      computeWorkflowProgress({
        ...runningWf,
        status: "running",
        currentPhase: "Discover",
        phases: [{ name: "Discover", logs: [], agents: [] }],
      }),
      { completedStages: 0, totalStages: 1, progressPct: 12 },
    );
    assert.deepEqual(
      computeWorkflowProgress({ ...runningWf, phases: [], status: "running" }),
      { completedStages: 0, totalStages: 0, progressPct: 15 },
    );
    // Failed workflows do not apply the running progress floor.
    assert.deepEqual(
      computeWorkflowProgress({
        ...runningWf,
        status: "failed",
        phases: [{ name: "Discover", logs: [], agents: [] }],
      }),
      { completedStages: 0, totalStages: 1, progressPct: 0 },
    );
    assert.deepEqual(
      computeWorkflowProgress({ ...runningWf, phases: [], status: "failed" }),
      { completedStages: 0, totalStages: 0, progressPct: 0 },
    );
  });

  it("formats workflow elapsed durations across seconds, minutes, hours, clock skew, and invalid dates", () => {
    assert.equal(formatWorkflowElapsed(undefined, undefined, 1000), "");
    assert.equal(formatWorkflowElapsed("not-a-date", undefined, 1000), "");
    assert.equal(formatWorkflowElapsed("2026-12-03T10:00:00Z", "bad-date"), "");
    assert.equal(formatWorkflowElapsed("2026-12-03T10:00:10Z", "2026-12-03T10:00:00Z"), "0s");
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", "2026-12-03T10:00:45Z"),
      "45s",
    );
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", "2026-12-03T10:02:00Z"),
      "2m",
    );
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", "2026-12-03T10:02:15Z"),
      "2m 15s",
    );
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", "2026-12-03T12:00:00Z"),
      "2h",
    );
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", "2026-12-03T11:05:00Z"),
      "1h 5m",
    );
    assert.equal(
      formatWorkflowElapsed("2026-12-03T10:00:00Z", undefined, Date.parse("2026-12-03T10:00:12Z")),
      "12s",
    );
  });

  it("matches timeline workflow calls by taskId, scriptPath, script, running status, and tail order", () => {
    const olderCompletedWf: WorkflowItem = {
      id: "conv/task-0",
      taskId: "conv/task-0",
      description: "Audit",
      scriptPath: "/repo/old.py",
      script: 'phase("Old")\nrun()',
      status: "completed",
      phases: [],
    };
    const runningWf: WorkflowItem = {
      id: "conv/task-1",
      taskId: "conv/task-1",
      description: "Audit",
      scriptPath: "/repo/live.py",
      script: 'phase("Live")\nrun()',
      status: "running",
      phases: [],
    };
    const newerCompletedWf: WorkflowItem = {
      id: "conv/task-2",
      taskId: "conv/task-2",
      description: "Audit",
      scriptPath: "/repo/new.py",
      script: 'phase("New")\nrun()',
      status: "completed",
      phases: [],
    };
    // Place runningWf before newerCompletedWf so "running" and "tail" are distinct items.
    const workflows = [olderCompletedWf, runningWf, newerCompletedWf];

    assert.equal(
      matchWorkflowForCall(workflows, { description: "Other", taskId: "conv/task-0" }),
      olderCompletedWf,
    );
    assert.equal(
      matchWorkflowForCall(workflows, { description: "Audit", taskId: "conv/missing" }),
      runningWf,
    );
    assert.equal(
      matchWorkflowForCall(workflows, { description: "Audit", scriptPath: "/repo/old.py" }),
      olderCompletedWf,
    );
    assert.equal(
      matchWorkflowForCall(workflows, { description: "Audit", script: 'phase("Old")\nrun()' }),
      olderCompletedWf,
    );
    // Truncated script preview still matches full script via prefix check, without false short-prefix hits.
    const truncatedWf: WorkflowItem = {
      ...olderCompletedWf,
      id: "conv/task-3",
      taskId: "conv/task-3",
      script: 'phase("Long")…',
    };
    assert.equal(
      matchWorkflowForCall([truncatedWf, newerCompletedWf], {
        description: "Audit",
        script: 'phase("Long")\nmore_code()',
      }),
      truncatedWf,
    );
    assert.equal(matchWorkflowForCall(workflows, { description: "Audit" }), runningWf);
    assert.equal(
      matchWorkflowForCall([olderCompletedWf, newerCompletedWf], { description: "Audit" }),
      newerCompletedWf,
    );
    assert.equal(matchWorkflowForCall([olderCompletedWf], { description: "Audit" }), olderCompletedWf);
    assert.equal(matchWorkflowForCall(workflows, { description: "Missing" }), undefined);
    assert.equal(matchWorkflowForCall([], { description: "Audit" }), undefined);
  });

  it("resolves inspector container width within Paseo PluginPopoverSurface bounds across modes", () => {
    // Independent host spec: Paseo PluginPopoverSurface maxWidth=420,
    // 1px border*2 + 12px PluginPopoverContent padding*2 = 26px.
    const PASEO_SURFACE_INNER_MAX_WIDTH = 420 - 2 * (1 + 12);
    // WorkflowCard compact horizontal chrome: 1px border*2 + 10px body padding*2 = 22px.
    const WORKFLOW_CARD_COMPACT_CHROME = 2 * (1 + 10);
    const minUsablePopoverWidth =
      resolveWorkflowLayout("popover", false).columnWidth + WORKFLOW_CARD_COMPACT_CHROME;

    const desktopPopoverWidth = resolveInspectorContainerWidth("popover", false);
    assert.equal(typeof desktopPopoverWidth, "number");
    assert.ok(
      typeof desktopPopoverWidth === "number" &&
        Number.isFinite(desktopPopoverWidth) &&
        desktopPopoverWidth >= minUsablePopoverWidth &&
        desktopPopoverWidth <= PASEO_SURFACE_INNER_MAX_WIDTH,
      `expected desktop popover width (${String(desktopPopoverWidth)}) within [${minUsablePopoverWidth}, ${PASEO_SURFACE_INNER_MAX_WIDTH}]`,
    );
    assert.equal(resolveInspectorContainerWidth("popover", true), "100%");
    assert.equal(resolveInspectorContainerWidth("panel", false), undefined);
    assert.equal(resolveInspectorContainerWidth("panel", true), undefined);
  });

  it("resolves narrow vs wide workflow layouts and column width invariants across all surface modes", () => {
    const cases: ReadonlyArray<{
      mode: "popover" | "panel" | "timeline";
      compact: boolean;
      expectedNarrow: boolean;
      expectedViewMode: "list" | "lanes";
    }> = [
      { mode: "popover", compact: false, expectedNarrow: true, expectedViewMode: "list" },
      { mode: "popover", compact: true, expectedNarrow: true, expectedViewMode: "list" },
      { mode: "panel", compact: false, expectedNarrow: false, expectedViewMode: "lanes" },
      { mode: "panel", compact: true, expectedNarrow: true, expectedViewMode: "list" },
      { mode: "timeline", compact: false, expectedNarrow: false, expectedViewMode: "lanes" },
      { mode: "timeline", compact: true, expectedNarrow: true, expectedViewMode: "list" },
    ];

    const narrowWidths = new Set<number>();
    const wideWidths = new Set<number>();

    for (const { mode, compact, expectedNarrow, expectedViewMode } of cases) {
      const layout = resolveWorkflowLayout(mode, compact);
      assert.equal(layout.narrow, expectedNarrow, `${mode} (compact=${compact}) narrow`);
      assert.equal(
        layout.defaultViewMode,
        expectedViewMode,
        `${mode} (compact=${compact}) defaultViewMode`,
      );
      assert.ok(
        Number.isFinite(layout.columnWidth) && layout.columnWidth > 0,
        `${mode} (compact=${compact}) columnWidth must be positive and finite`,
      );
      (expectedNarrow ? narrowWidths : wideWidths).add(layout.columnWidth);
    }

    assert.equal(narrowWidths.size, 1, "all narrow layouts should share one column width");
    assert.equal(wideWidths.size, 1, "all wide layouts should share one column width");
    const [narrowWidth] = narrowWidths;
    const [wideWidth] = wideWidths;
    assert.ok(
      narrowWidth < wideWidth,
      `expected narrow columnWidth (${narrowWidth}) < wide columnWidth (${wideWidth})`,
    );
  });
});

describe("client snapshot store", () => {
  it("deduplicates subscriptions per agentId, isolates agents, ignores stale callbacks, and tears down on detach", () => {
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;
    const emitters = new Map<string, (snap: AgentInspectorSnapshot) => void>();

    const detach = attachSnapshotSubscriber((agentId, onEvent) => {
      subscribeCalls += 1;
      emitters.set(agentId, onEvent);
      return () => {
        unsubscribeCalls += 1;
        emitters.delete(agentId);
      };
    });

    try {
      let notificationsA = 0;
      let notificationsB = 0;
      const unsub1 = subscribeAgentSnapshot("agent-1", () => {
        notificationsA += 1;
      });
      const unsub2 = subscribeAgentSnapshot("agent-1", () => {
        notificationsB += 1;
      });

      assert.equal(subscribeCalls, 1);
      assert.equal(unsubscribeCalls, 0);
      assert.equal(getAgentSnapshot("agent-1"), null);

      const emitAgent1 = emitters.get("agent-1");
      assert.ok(emitAgent1);
      const snap: AgentInspectorSnapshot = {
        agentId: "agent-1",
        sessionId: "conv-1",
        steps: [],
        workflows: [],
        subagents: [],
        backgroundTasks: [],
        updatedAt: "2026-12-03T10:00:00Z",
      };
      emitAgent1(snap);
      assert.equal(notificationsA, 1);
      assert.equal(notificationsB, 1);
      assert.deepEqual(getAgentSnapshot("agent-1"), snap);

      // Removing one listener stops notifying it while keeping the shared subscription alive.
      unsub1();
      unsub1();
      assert.equal(unsubscribeCalls, 0);
      const snap2: AgentInspectorSnapshot = { ...snap, updatedAt: "2026-12-03T10:01:00Z" };
      emitAgent1(snap2);
      assert.equal(notificationsA, 1);
      assert.equal(notificationsB, 2);
      assert.deepEqual(getAgentSnapshot("agent-1"), snap2);

      // Distinct agentIds maintain isolated subscriptions and snapshots.
      let notificationsAgent2 = 0;
      const unsubAgent2 = subscribeAgentSnapshot("agent-2", () => {
        notificationsAgent2 += 1;
      });
      assert.equal(subscribeCalls, 2);
      const snapAgent2: AgentInspectorSnapshot = {
        ...snap,
        agentId: "agent-2",
        sessionId: "conv-2",
      };
      emitters.get("agent-2")!(snapAgent2);
      assert.equal(notificationsAgent2, 1);
      assert.equal(notificationsB, 2);
      assert.deepEqual(getAgentSnapshot("agent-2"), snapAgent2);

      // Removing the last listener releases the subscription, clears cache, and ignores stale callbacks.
      unsub2();
      unsub2();
      assert.equal(unsubscribeCalls, 1);
      assert.equal(getAgentSnapshot("agent-1"), null);
      emitAgent1(snap);
      assert.equal(getAgentSnapshot("agent-1"), null);
      assert.equal(notificationsB, 2);

      // Empty agentId is a safe no-op.
      const noop = subscribeAgentSnapshot("", () => {});
      noop();
      assert.equal(subscribeCalls, 2);

      // detach() tears down remaining active subscriptions and clears activeSubscriber.
      detach();
      assert.equal(unsubscribeCalls, 2);
      assert.equal(getAgentSnapshot("agent-2"), null);
      const unsubAfterDetach = subscribeAgentSnapshot("agent-3", () => {});
      assert.equal(subscribeCalls, 2);
      unsubAfterDetach();
      unsubAgent2();
    } finally {
      detach();
    }
  });

  it("starts subscriptions registered before attachSnapshotSubscriber is called", () => {
    let subscribeCalls = 0;
    let notifications = 0;
    const unsub = subscribeAgentSnapshot("agent-early", () => {
      notifications += 1;
    });

    let emit: ((snap: AgentInspectorSnapshot) => void) | undefined;
    const detach = attachSnapshotSubscriber((agentId, onEvent) => {
      subscribeCalls += 1;
      assert.equal(agentId, "agent-early");
      emit = onEvent;
      return () => {};
    });

    try {
      assert.equal(subscribeCalls, 1);
      assert.ok(emit);
      const snap: AgentInspectorSnapshot = {
        agentId: "agent-early",
        sessionId: "conv-early",
        steps: [],
        workflows: [],
        subagents: [],
        backgroundTasks: [],
        updatedAt: "2026-12-03T10:05:00Z",
      };
      emit(snap);
      assert.equal(notifications, 1);
      assert.deepEqual(getAgentSnapshot("agent-early"), snap);
    } finally {
      unsub();
      detach();
    }
  });
});

describe("client summary store", () => {
  beforeEach(() => clearAgentSummaries());
  afterEach(() => clearAgentSummaries());

  it("stores, replaces, deduplicates, notifies subscribers, and clears safely", () => {
    let notifications = 0;
    const unsubscribe = subscribeAgentSummaries(() => {
      notifications += 1;
    });

    try {
      clearAgentSummaries();
      assert.equal(notifications, 0);
      assert.equal(getAgentSummary("agent-1"), undefined);

      const first = makeSummary({ agentId: "agent-1" });
      const second = makeSummary({ agentId: "agent-2", stepsDone: 2, activeStepTitle: "Verify" });
      setAgentSummaries([first, second]);
      assert.equal(notifications, 1);
      assert.deepEqual(getAgentSummary("agent-1"), first);
      assert.deepEqual(getAgentSummary("agent-2"), second);

      const dupFirst = makeSummary({ agentId: "agent-1", stepsDone: 1 });
      const dupSecond = makeSummary({ agentId: "agent-1", stepsDone: 2 });
      setAgentSummaries([dupFirst, dupSecond]);
      assert.equal(notifications, 2);
      assert.deepEqual(getAgentSummary("agent-1"), dupSecond);
      assert.equal(getAgentSummary("agent-2"), undefined);

      setAgentSummaries([]);
      assert.equal(notifications, 3);
      assert.equal(getAgentSummary("agent-1"), undefined);

      const third = makeSummary({ agentId: "agent-3", stepsDone: 3, activeStepTitle: null });
      setAgentSummaries([third]);
      assert.equal(notifications, 4);
      assert.deepEqual(getAgentSummary("agent-3"), third);

      clearAgentSummaries();
      assert.equal(notifications, 5);
      assert.equal(getAgentSummary("agent-3"), undefined);

      unsubscribe();
      setAgentSummaries([first]);
      assert.equal(notifications, 5);
    } finally {
      unsubscribe();
    }
  });
});
