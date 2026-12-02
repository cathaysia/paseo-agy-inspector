import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { transformAgyToolCall } from "../client/transformers.ts";
import {
  countCompletedSteps,
  formatBackgroundPillLabel,
  formatSubagentsPillLabel,
  formatTasksPillLabel,
  parseStepsValue,
  parseSubagentCallInput,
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
