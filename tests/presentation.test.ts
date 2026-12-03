import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  isLiveInProgressSnapshot,
  parseHexLuminance,
  resolveRunningColor,
  summarizeStepList,
} from "../client/presentation.ts";
import {
  clearAgentSummaries,
  getAgentSummary,
  setAgentSummaries,
  subscribeAgentSummaries,
} from "../client/summary-store.ts";
import type { AgentSummary } from "../shared/schemas.ts";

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
