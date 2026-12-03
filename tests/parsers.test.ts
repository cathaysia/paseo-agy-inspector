import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { transformAgyToolCall } from "../client/transformers.ts";
import {
  countCompletedSteps,
  countWorkflowAgents,
  extractWorkflowTaskId,
  formatBackgroundPillLabel,
  formatSubagentsPillLabel,
  formatTasksPillLabel,
  formatWorkflowsPillLabel,
  parseStepsValue,
  parseSubagentCallInput,
  parseWorkflowCallInput,
} from "../shared/parsers.ts";

describe("shared parsers", () => {
  it("parses direct array, object wrapper, and JSON-stringified steps", () => {
    const rawArray = [
      { title: "Inspect repo", status: "done" },
      { title: "Write tests", status: "in_progress" },
      { title: "Deploy", status: "completed" },
      { title: "Optional cleanup", status: "skipped" },
      { title: "Bad step", status: "unknown_status" },
    ];
    const parsed = parseStepsValue(rawArray);
    assert.deepEqual(parsed, [
      { title: "Inspect repo", status: "done" },
      { title: "Write tests", status: "in_progress" },
      { title: "Deploy", status: "done" },
      { title: "Optional cleanup", status: "skipped" },
    ]);
    assert.equal(countCompletedSteps(parsed), 2);

    assert.deepEqual(parseStepsValue({ steps: rawArray }), parsed);
    assert.deepEqual(parseStepsValue(JSON.stringify(rawArray)), parsed);
    assert.deepEqual(parseStepsValue("not-json"), []);
    assert.deepEqual(
      parseStepsValue([
        null,
        { title: "   ", status: "done" },
        { title: "Retry build", status: "FAILED" },
        { title: "Wait review", status: "pending" },
      ]),
      [
        { title: "Retry build", status: "failed" },
        { title: "Wait review", status: "pending" },
      ],
    );
    assert.deepEqual(parseStepsValue(null), []);
    assert.deepEqual(parseStepsValue({}), []);
  });

  it("parses invoke_subagent input across ACP, quoted transcript, and fallback shapes", () => {
    const fromAcp = parseSubagentCallInput({
      Role: "Code Reviewer",
      TypeName: "research",
      Model: "flash",
      Prompt: "Audit the API layer",
    });
    assert.deepEqual(fromAcp, {
      role: "Code Reviewer",
      typeName: "research",
      model: "flash",
      prompt: "Audit the API layer",
    });

    const fromTranscript = parseSubagentCallInput({
      Role: '"Test Reviewer"',
      TypeName: '"research"',
      Prompt: '"Check tests"',
    });
    assert.deepEqual(fromTranscript, {
      role: "Test Reviewer",
      typeName: "research",
      model: undefined,
      prompt: "Check tests",
    });

    assert.deepEqual(parseSubagentCallInput({ typeName: "research", model: "  " }), {
      role: "research",
      typeName: "research",
      model: undefined,
      prompt: "",
    });
    assert.equal(parseSubagentCallInput({}), null);
    assert.equal(parseSubagentCallInput(null), null);
  });

  it("formats separate tasks, subagents, and background pill labels like native Paseo pills", () => {
    assert.equal(formatTasksPillLabel({ stepsDone: 2, stepsTotal: 5 }), "2/5 tasks");
    assert.equal(formatTasksPillLabel({ stepsDone: 6, stepsTotal: 6 }), "6/6 tasks");

    assert.equal(
      formatSubagentsPillLabel({ runningSubagents: 1, totalSubagents: 1 }),
      "1 subagent working",
    );
    assert.equal(
      formatSubagentsPillLabel({ runningSubagents: 2, totalSubagents: 2 }),
      "2 subagents working",
    );
    assert.equal(
      formatSubagentsPillLabel({ runningSubagents: 1, totalSubagents: 3 }),
      "1/3 subagents",
    );
    assert.equal(
      formatSubagentsPillLabel({ runningSubagents: 0, totalSubagents: 1 }),
      "1 subagent",
    );
    assert.equal(
      formatSubagentsPillLabel({ runningSubagents: 0, totalSubagents: 3 }),
      "3 subagents",
    );

    assert.equal(
      formatBackgroundPillLabel({ runningTasks: 1, totalTasks: 1 }),
      "1 background task",
    );
    assert.equal(
      formatBackgroundPillLabel({ runningTasks: 2, totalTasks: 4 }),
      "2 background tasks",
    );
    assert.equal(
      formatBackgroundPillLabel({ runningTasks: 0, totalTasks: 1 }),
      "1 bg done",
    );
    assert.equal(
      formatBackgroundPillLabel({ runningTasks: 0, totalTasks: 3 }),
      "3 bg done",
    );

    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 1, totalWorkflows: 1 }),
      "1 workflow running",
    );
    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 2, totalWorkflows: 2 }),
      "2 workflows running",
    );
    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 1, totalWorkflows: 3 }),
      "1/3 workflows",
    );
    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 0, totalWorkflows: 1 }),
      "1 workflow",
    );
    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 0, totalWorkflows: 0 }),
      "0 workflows",
    );
    assert.equal(
      formatWorkflowsPillLabel({ runningWorkflows: 0, totalWorkflows: 3 }),
      "3 workflows",
    );
  });

  it("parses run_workflow input across ACP, quoted transcript, whitespace, and scriptPath fallback shapes", () => {
    assert.deepEqual(
      parseWorkflowCallInput({
        Description: "Audit parsers",
        Script: 'phase("Check")\nlog("ok")',
        Cwd: "/repo",
      }),
      {
        description: "Audit parsers",
        script: 'phase("Check")\nlog("ok")',
        cwd: "/repo",
      },
    );

    assert.deepEqual(
      parseWorkflowCallInput({
        Description: '"Review PR"',
        ScriptPath: '"/tmp/workflows/review.py"',
        Cwd: "   ",
      }),
      {
        description: "Review PR",
        scriptPath: "/tmp/workflows/review.py",
      },
    );

    assert.deepEqual(parseWorkflowCallInput({ scriptPath: "C:\\work\\nightly_check.py" }), {
      description: "nightly_check.py",
      scriptPath: "C:\\work\\nightly_check.py",
    });

    assert.deepEqual(parseWorkflowCallInput({ scriptPath: "/tmp/workflows/" }), {
      description: "workflows",
      scriptPath: "/tmp/workflows/",
    });

    assert.deepEqual(parseWorkflowCallInput({ scriptPath: "/" }), {
      description: "Workflow",
      scriptPath: "/",
    });

    assert.deepEqual(parseWorkflowCallInput({ scriptPath: "audit.py" }), {
      description: "audit.py",
      scriptPath: "audit.py",
    });

    assert.deepEqual(parseWorkflowCallInput({ Description: "Audit only" }), {
      description: "Audit only",
    });

    assert.deepEqual(parseWorkflowCallInput({ Script: "print(1)" }), {
      description: "Workflow",
      script: "print(1)",
    });

    assert.equal(
      parseWorkflowCallInput({ Description: "  ", Script: " ", ScriptPath: " ", Cwd: "  " }),
      null,
    );
    assert.equal(parseWorkflowCallInput({}), null);
    assert.equal(parseWorkflowCallInput(null), null);
  });

  it("extracts workflow task IDs from string and wrapper outputs and rejects malformed values", () => {
    assert.equal(
      extractWorkflowTaskId(
        "Tool is running as a background task with task id: conv_9.1/task-41\nTask logs are available at: file:///tmp/task-41.log",
      ),
      "conv_9.1/task-41",
    );
    assert.equal(
      extractWorkflowTaskId({ output: "Background Task With Task ID: conv-1/task-1" }),
      "conv-1/task-1",
    );
    assert.equal(
      extractWorkflowTaskId({ text: "background task with task id: conv-2/task-2" }),
      "conv-2/task-2",
    );
    assert.equal(
      extractWorkflowTaskId({ content: "background task with task id: conv-3/task-3" }),
      "conv-3/task-3",
    );
    assert.equal(
      extractWorkflowTaskId({ result: "background task with task id: conv-4/task-4" }),
      "conv-4/task-4",
    );
    assert.equal(
      extractWorkflowTaskId({
        output: 123,
        content: "background task with task id: conv-5/task-5",
      }),
      "conv-5/task-5",
    );
    assert.equal(extractWorkflowTaskId("background task with task id: task-41"), undefined);
    assert.equal(extractWorkflowTaskId({ content: 123 }), undefined);
    assert.equal(extractWorkflowTaskId(["background task with task id: conv-1/task-1"]), undefined);
    assert.equal(extractWorkflowTaskId("Workflow completed."), undefined);
    assert.equal(extractWorkflowTaskId(null), undefined);
  });

  it("counts workflow agents across empty, multi-phase, and cancelled states", () => {
    assert.deepEqual(countWorkflowAgents([]), { running: 0, done: 0, failed: 0, total: 0 });
    assert.deepEqual(
      countWorkflowAgents([
        {
          name: "Review",
          logs: [],
          agents: [
            { role: "A", typeName: "self", status: "running", stepCount: 1, recentSteps: [] },
            { role: "B", typeName: "self", status: "done", stepCount: 2, recentSteps: [] },
          ],
        },
        {
          name: "Verify",
          logs: [],
          agents: [
            { role: "C", typeName: "self", status: "failed", stepCount: 1, recentSteps: [] },
            { role: "D", typeName: "self", status: "cancelled", stepCount: 0, recentSteps: [] },
          ],
        },
      ]),
      { running: 1, done: 1, failed: 1, total: 4 },
    );
  });
});

describe("timeline transformer", () => {
  it("transforms update_steps tool calls into agy-step-list items", () => {
    const result = transformAgyToolCall({
      phase: "complete",
      item: {
        type: "tool_call",
        callId: "call_1",
        name: "update_steps",
        status: "completed",
        error: null,
        detail: {
          type: "unknown",
          input: {
            steps: [
              { title: "Step A", status: "done" },
              { title: "Step B", status: "in_progress" },
            ],
          },
          output: null,
        },
      },
    });

    assert.deepEqual(result, {
      items: [
        {
          type: "plugin",
          kind: "agy-step-list",
          version: 1,
          data: {
            steps: [
              { title: "Step A", status: "done" },
              { title: "Step B", status: "in_progress" },
            ],
          },
        },
      ],
    });
  });

  it("transforms invoke_subagent tool calls into agy-subagent-call items", () => {
    const result = transformAgyToolCall({
      phase: "streaming",
      item: {
        type: "tool_call",
        callId: "call_2",
        name: "invoke_subagent",
        status: "running",
        error: null,
        detail: {
          type: "unknown",
          input: {
            Role: "Code Reviewer",
            TypeName: "research",
            Model: "flash",
            Prompt: "Review parser edge cases",
          },
          output: null,
        },
      },
    });

    assert.deepEqual(result, {
      items: [
        {
          type: "plugin",
          kind: "agy-subagent-call",
          version: 1,
          data: {
            role: "Code Reviewer",
            typeName: "research",
            model: "flash",
            prompt: "Review parser edge cases",
            status: "running",
          },
        },
      ],
    });
  });

  it("transforms run_workflow tool calls into agy-workflow-call items", () => {
    const result = transformAgyToolCall({
      phase: "complete",
      item: {
        type: "tool_call",
        callId: "call_wf",
        name: "run_workflow",
        status: "running",
        error: null,
        detail: {
          type: "unknown",
          input: {
            Description: "Audit handlers",
            Script: 'phase("Scan")\nlog("done")',
            Cwd: "/workspace/app",
          },
          output:
            "Tool is running as a background task with task id: conv-1/task-9\nTask logs are available at: file:///tmp/task-9.log",
        },
      },
    });

    assert.deepEqual(result, {
      items: [
        {
          type: "plugin",
          kind: "agy-workflow-call",
          version: 1,
          data: {
            description: "Audit handlers",
            taskId: "conv-1/task-9",
            script: 'phase("Scan")\nlog("done")',
            cwd: "/workspace/app",
            status: "running",
          },
        },
      ],
    });

    const syncResult = transformAgyToolCall({
      phase: "complete",
      item: {
        type: "tool_call",
        callId: "call_wf_sync",
        name: "run_workflow",
        status: "completed",
        error: null,
        detail: {
          type: "unknown",
          input: { Description: "Sync check", ScriptPath: "/repo/check.py" },
          output: "Workflow completed.",
        },
      },
    });
    assert.deepEqual(syncResult, {
      items: [
        {
          type: "plugin",
          kind: "agy-workflow-call",
          version: 1,
          data: {
            description: "Sync check",
            scriptPath: "/repo/check.py",
            status: "completed",
          },
        },
      ],
    });
    assert.equal("taskId" in syncResult!.items[0].data, false);

    assert.equal(
      transformAgyToolCall({
        phase: "complete",
        item: {
          type: "tool_call",
          callId: "call_wf_empty",
          name: "run_workflow",
          status: "completed",
          error: null,
          detail: { type: "unknown", input: {}, output: null },
        },
      }),
      undefined,
    );
  });

  it("returns undefined for unrelated tools, empty inputs, and non-unknown details", () => {
    assert.equal(
      transformAgyToolCall({
        phase: "complete",
        item: {
          type: "tool_call",
          callId: "call_3",
          name: "read_file",
          status: "completed",
          error: null,
          detail: { type: "unknown", input: { Path: "/tmp/a" }, output: null },
        },
      }),
      undefined,
    );
    assert.equal(
      transformAgyToolCall({
        phase: "complete",
        item: {
          type: "tool_call",
          callId: "call_4",
          name: "update_steps",
          status: "completed",
          error: null,
          detail: { type: "unknown", input: { steps: [] }, output: null },
        },
      }),
      undefined,
    );
    assert.equal(
      transformAgyToolCall({
        phase: "complete",
        item: {
          type: "tool_call",
          callId: "call_5",
          name: "invoke_subagent",
          status: "completed",
          error: null,
          detail: { type: "unknown", input: {}, output: null },
        },
      }),
      undefined,
    );
    assert.equal(
      transformAgyToolCall({
        phase: "complete",
        item: {
          type: "tool_call",
          callId: "call_6",
          name: "update_steps",
          status: "completed",
          error: null,
          detail: { type: "read", filePath: "/tmp/a" },
        },
      }),
      undefined,
    );
  });
});
