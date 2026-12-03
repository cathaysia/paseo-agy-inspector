import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { InspectorStore } from "../server/inspector-store.ts";
import { parseParentTranscript } from "../server/transcript-parser.ts";
import {
  extractWorkflowError,
  isWorkflowSystemMessageContent,
  parseSyncWorkflowResult,
  parseWorkflowLog,
  parseWorkflowSystemMessage,
} from "../server/workflow-parser.ts";

describe("workflow log parser", () => {
  it("parses multi-phase logs, agents with colons, continuations, output, and trailing log URI", () => {
    const raw = [
      "- pre-phase note",
      "- [phase] Discover",
      "- scanning repo",
      "  continuation line",
      '- [agent:self] Review: api.ts: done (1d2d30b2-e231-449e-bb50-36313e6ef612): "ok: done (1)"',
      "  second result line",
      "- [phase] Verify",
      "- [agent:research] Security auditor: running (7149ce83-e44c-4a71-affd-e4a7a5f5503f)",
      "- [agent:self] Completed alias: completed (conv-alias-1): ok",
      "- [agent:self] Error alias: error: crashed",
      "- [agent:self] Cancelled alias: canceled",
      "Output:",
      "Log: file:///tmp/mid-output.log",
      "Log: /var/log/app.log",
      "line 2",
      "Log: file:///tmp/brain/conv-1/.system_generated/tasks/task-10.log",
      "",
    ].join("\r\n");

    const parsed = parseWorkflowLog(raw);
    assert.deepEqual(parsed, {
      currentPhase: "Verify",
      output: "Log: file:///tmp/mid-output.log\nLog: /var/log/app.log\nline 2",
      logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-10.log",
      phases: [
        {
          name: "",
          logs: ["pre-phase note"],
          agents: [],
        },
        {
          name: "Discover",
          logs: ["scanning repo\n  continuation line"],
          agents: [
            {
              conversationId: "1d2d30b2-e231-449e-bb50-36313e6ef612",
              typeName: "self",
              role: "Review: api.ts",
              status: "done",
              resultPreview: '"ok: done (1)"\n  second result line',
              stepCount: 0,
              recentSteps: [],
            },
          ],
        },
        {
          name: "Verify",
          logs: [],
          agents: [
            {
              conversationId: "7149ce83-e44c-4a71-affd-e4a7a5f5503f",
              typeName: "research",
              role: "Security auditor",
              status: "running",
              stepCount: 0,
              recentSteps: [],
            },
            {
              conversationId: "conv-alias-1",
              typeName: "self",
              role: "Completed alias",
              status: "done",
              resultPreview: "ok",
              stepCount: 0,
              recentSteps: [],
            },
            {
              typeName: "self",
              role: "Error alias",
              status: "failed",
              resultPreview: "crashed",
              stepCount: 0,
              recentSteps: [],
            },
            {
              typeName: "self",
              role: "Cancelled alias",
              status: "cancelled",
              stepCount: 0,
              recentSteps: [],
            },
          ],
        },
      ],
    });

    assert.deepEqual(parseWorkflowLog(""), { phases: [] });
    assert.deepEqual(parseWorkflowLog("Output:\nLog: /var/log/app.log\n"), {
      phases: [],
      output: "Log: /var/log/app.log",
    });
  });

  it("enforces phase log caps and head/tail truncation limits", () => {
    const manyLogs = Array.from({ length: 121 }, (_, idx) => `- log-${idx + 1}`);
    const longResult = `HEAD-${"r".repeat(610)}`;
    const longOutput = `${"x".repeat(3995)}TAIL-END`;
    const raw = [
      "- [phase] Stress",
      ...manyLogs,
      `- [agent:self] Verbose: done (conv-v): ${longResult}`,
      "Output:",
      longOutput,
    ].join("\n");

    const parsed = parseWorkflowLog(raw);
    assert.equal(parsed.phases[0].logs.length, 120);
    assert.equal(parsed.phases[0].logs[0], "log-2");
    assert.equal(parsed.phases[0].logs[119], "log-121");

    const preview = parsed.phases[0].agents[0].resultPreview!;
    assert.equal(preview.length, 600);
    assert.ok(preview.startsWith("HEAD-"));
    assert.ok(preview.endsWith("…"));

    const output = parsed.output!;
    assert.equal(output.length, 4000);
    assert.ok(output.startsWith("…"));
    assert.ok(output.endsWith("TAIL-END"));

    const longErr = `workflow execution failed: ${"e".repeat(1900)}`;
    const extracted = extractWorkflowError(longErr)!;
    assert.equal(extracted.length, 1800);
    assert.ok(extracted.startsWith("workflow execution failed: "));
    assert.ok(extracted.endsWith("…"));
  });

  it("parses sync completions, workflow errors, and all async system message variants", () => {
    assert.deepEqual(
      parseSyncWorkflowResult(
        'Workflow "Sync OK" completed.\nLogs:\n- [phase] Build\n- compiled\nOutput:\nready',
      ),
      {
        description: "Sync OK",
        parsed: {
          currentPhase: "Build",
          output: "ready",
          phases: [{ name: "Build", logs: ["compiled"], agents: [] }],
        },
      },
    );
    assert.equal(parseSyncWorkflowResult("Command exited with code 0.\nWorkflow completed."), null);

    assert.equal(
      extractWorkflowError(
        "Encountered error in step execution: workflow execution failed (line 3): RuntimeError: boom",
      ),
      "workflow execution failed (line 3): RuntimeError: boom",
    );
    assert.equal(
      extractWorkflowError("workflow execution failed: direct error"),
      "workflow execution failed: direct error",
    );
    assert.equal(
      extractWorkflowError(
        "generic body without workflow prefix",
        "workflow execution failed (line 7): from rowError\nLog: file:///tmp/a.log",
      ),
      "workflow execution failed (line 7): from rowError",
    );
    assert.equal(extractWorkflowError("Command output:\nworkflow execution failed"), null);

    assert.deepEqual(
      parseWorkflowSystemMessage(
        'Task id "conv-1/task-9" failed with result:\nEncountered error in tool execution: workflow execution failed (line 2): ValueError: bad\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-9.log',
      ),
      {
        status: "failed",
        error: "workflow execution failed (line 2): ValueError: bad",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-9.log",
      },
    );

    assert.deepEqual(
      parseWorkflowSystemMessage(
        'Task id "conv-1/task-10" finished with result:\nWorkflow "Audit" completed.\nLogs:\n- [phase] Check\n- all green\nOutput:\nsummary=ok\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-10.log',
      ),
      {
        status: "completed",
        description: "Audit",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-10.log",
        parsed: {
          currentPhase: "Check",
          output: "summary=ok",
          logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-10.log",
          phases: [{ name: "Check", logs: ["all green"], agents: [] }],
        },
      },
    );

    assert.deepEqual(
      parseWorkflowSystemMessage(
        'Task id "conv-1/task-11" finished with result:\nEncountered error in tool execution: workflow execution failed (line 4): KeyError\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-11.log',
      ),
      {
        status: "failed",
        error: "workflow execution failed (line 4): KeyError",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-11.log",
      },
    );

    assert.deepEqual(
      parseWorkflowSystemMessage(
        'Task id "conv-1/task-12" finished with result:\n- [phase] Fallback\n- raw log line\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-12.log',
      ),
      {
        status: "completed",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-12.log",
        parsed: {
          currentPhase: "Fallback",
          logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-12.log",
          phases: [{ name: "Fallback", logs: ["raw log line"], agents: [] }],
        },
      },
    );

    assert.deepEqual(parseWorkflowSystemMessage("Workflow task was cancelled by user"), {
      status: "cancelled",
    });
    assert.equal(parseWorkflowSystemMessage("unrecognized notification text"), null);

    assert.equal(
      isWorkflowSystemMessageContent(
        'Task id "conv-1/task-1" finished with result:\nCommand exited with code 0.\n\nCommand output:\nWorkflow "Fake" completed.\nworkflow execution failed',
      ),
      false,
    );
    assert.equal(
      isWorkflowSystemMessageContent(
        'Task id "conv-1/task-1" failed with result:\nEncountered error in tool execution: workflow execution failed (line 1): Boom',
      ),
      true,
    );
  });
});

describe("transcript parser workflow support", () => {
  it("tracks sync, async completed, async failed, and cancelled workflows alongside background commands without stealing", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-03T10:00:00Z",
        tool_calls: [
          {
            name: "run_command",
            args: { CommandLine: '"git status"', toolSummary: '"Git status"', IsDaemon: "false" },
          },
          {
            name: "run_workflow",
            args: {
              Description: '"Sync check"',
              Script: '"phase(\\"Build\\")\\nlog(\\"ok\\")"',
              WaitMsBeforeAsync: "5000",
            },
          },
          {
            name: "run_workflow",
            args: {
              Description: '"Sync broken"',
              Script: '"raise RuntimeError(\\"sync boom\\")"',
              WaitMsBeforeAsync: "5000",
            },
          },
          {
            name: "run_workflow",
            args: {
              Description: '"Async audit"',
              ScriptPath: '"/repo/audit.py"',
            },
          },
          {
            name: "run_command",
            args: { CommandLine: '"npm run watch"', toolSummary: '"Watch build"', IsDaemon: "true" },
          },
          {
            name: "run_workflow",
            args: {
              Description: '"Async crash"',
              Script: '"raise ValueError(\\"bad\\")"',
            },
          },
          {
            name: "run_workflow",
            args: {
              Description: '"Async cancel"',
              Script: '"await asyncio.sleep(60)"',
            },
          },
        ],
      }),
      // Sync run_command finishes immediately with quoted workflow output.
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-03T10:00:01Z",
        content:
          'Created At: 2026-12-03T10:00:00Z\nCompleted At: 2026-12-03T10:00:01Z\nCommand exited with code 0.\n\nCommand output:\nWorkflow "Fake inside stdout" completed.\nEncountered error in step execution: workflow execution failed',
      }),
      // Sync workflow completed.
      JSON.stringify({
        step_index: 3,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-03T10:00:02Z",
        content:
          'Created At: 2026-12-03T10:00:01Z\nCompleted At: 2026-12-03T10:00:02Z\nWorkflow "Sync check" completed.\nLogs:\n- [phase] Build\n- ok\nOutput:\nsync-done',
      }),
      // Sync workflow failed.
      JSON.stringify({
        step_index: 4,
        type: "GENERIC",
        status: "ERROR",
        error: "workflow execution failed (line 1): RuntimeError: sync boom",
        created_at: "2026-12-03T10:00:03Z",
        content:
          "Created At: 2026-12-03T10:00:02Z\nCompleted At: 2026-12-03T10:00:03Z\nEncountered error in step execution: workflow execution failed (line 1): RuntimeError: sync boom",
      }),
      // Background run_command launches WHILE pendingWorkflows still has 3 workflows (must NOT be stolen).
      JSON.stringify({
        step_index: 5,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:04Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-5\nTask Description: npm run watch\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-5.log",
      }),
      // Workflows launch OUT OF ORDER (Async crash first, then Async audit via scriptPath match, then Async cancel).
      JSON.stringify({
        step_index: 6,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:05Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-6\nTask Description: Async crash\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-6.log",
      }),
      JSON.stringify({
        step_index: 7,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:06Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-7\nTask Description: /repo/audit.py\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-7.log",
      }),
      JSON.stringify({
        step_index: 8,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:07Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-8\nTask Description: Async cancel\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-8.log",
      }),
      // Cross-conversation background task must be ignored.
      JSON.stringify({
        step_index: 9,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:08Z",
        content:
          "Tool is running as a background task with task id: other-conv/task-99\nTask Description: Foreign workflow",
      }),
      // Async completion + async failure via SYSTEM_MESSAGE.
      JSON.stringify({
        step_index: 10,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-03T10:00:10Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:10Z sender=conv-1/task-7 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-7" finished with result:\nWorkflow "Async audit" completed.\nLogs:\n- [phase] Review\n- [agent:self] Reviewer: done (child-wf-1): "clean"\nOutput:\npassed\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-7.log\n</SYSTEM_MESSAGE>',
      }),
      JSON.stringify({
        step_index: 11,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-03T10:00:11Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:11Z sender=conv-1/task-6 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-6" failed with result:\nEncountered error in tool execution: workflow execution failed (line 1): ValueError: bad\nLog: file:///tmp/brain/conv-1/.system_generated/tasks/task-6.log\n</SYSTEM_MESSAGE>',
      }),
      // Cancel task-8 via GENERIC cancelled row.
      JSON.stringify({
        step_index: 12,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-03T10:00:12Z",
        content: 'Task "conv-1/task-8" cancelled.',
      }),
      // Background command exits cleanly with quoted workflow text in stdout (must NOT be promoted).
      JSON.stringify({
        step_index: 13,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-03T10:00:15Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:15Z sender=conv-1/task-5 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-5" finished with result:\nCommand exited with code 0.\n\nCommand output:\nWorkflow "Not a workflow" completed.\nworkflow execution failed\n</SYSTEM_MESSAGE>',
      }),
    ].join("\n");

    const parsed = parseParentTranscript(lines, "conv-1");
    assert.deepEqual(parsed.backgroundTasks, [
      {
        taskId: "conv-1/task-5",
        kind: "daemon",
        description: "npm run watch",
        command: "npm run watch",
        status: "completed",
        exitCode: 0,
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:15Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-5.log",
      },
    ]);

    assert.deepEqual(parsed.workflows, [
      {
        id: "step-3",
        description: "Sync check",
        script: 'phase("Build")\nlog("ok")',
        scriptPath: undefined,
        status: "completed",
        currentPhase: "Build",
        phases: [{ name: "Build", logs: ["ok"], agents: [] }],
        output: "sync-done",
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:02Z",
        logPath: undefined,
      },
      {
        id: "step-4",
        description: "Sync broken",
        script: 'raise RuntimeError("sync boom")',
        scriptPath: undefined,
        status: "failed",
        phases: [],
        error: "workflow execution failed (line 1): RuntimeError: sync boom",
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:03Z",
      },
      {
        id: "conv-1/task-6",
        taskId: "conv-1/task-6",
        description: "Async crash",
        script: 'raise ValueError("bad")',
        scriptPath: undefined,
        status: "failed",
        phases: [],
        error: "workflow execution failed (line 1): ValueError: bad",
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:11Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-6.log",
      },
      {
        id: "conv-1/task-7",
        taskId: "conv-1/task-7",
        description: "Async audit",
        script: undefined,
        scriptPath: "/repo/audit.py",
        status: "completed",
        currentPhase: "Review",
        phases: [
          {
            name: "Review",
            logs: [],
            agents: [
              {
                conversationId: "child-wf-1",
                typeName: "self",
                role: "Reviewer",
                status: "done",
                resultPreview: '"clean"',
                stepCount: 0,
                recentSteps: [],
              },
            ],
          },
        ],
        output: "passed",
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:10Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-7.log",
      },
      {
        id: "conv-1/task-8",
        taskId: "conv-1/task-8",
        description: "Async cancel",
        script: "await asyncio.sleep(60)",
        scriptPath: undefined,
        status: "cancelled",
        phases: [],
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:12Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-8.log",
      },
    ]);
  });

  it("promotes unmatched tasks on workflow completion or failure and handles GENERIC status rows", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:00Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-1\nTask Description: Orphan ok\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-1.log",
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:01Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-2\nTask Description: Orphan fail\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-2.log",
      }),
      JSON.stringify({
        step_index: 3,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-03T10:00:02Z",
        tool_calls: [{ name: "run_workflow", args: { Description: '"Status polled"', Script: '"pass"' } }],
      }),
      JSON.stringify({
        step_index: 4,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-03T10:00:03Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-4\nTask Description: Status polled",
      }),
      JSON.stringify({
        step_index: 5,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-03T10:00:05Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:05Z sender=conv-1/task-1 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-1" finished with result:\nWorkflow "Orphan ok" completed.\nLogs:\n- [phase] Done\n</SYSTEM_MESSAGE>',
      }),
      JSON.stringify({
        step_index: 6,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-03T10:00:06Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:06Z sender=conv-1/task-2 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-2" failed with result:\nEncountered error in tool execution: workflow execution failed (line 2): OSError\n</SYSTEM_MESSAGE>',
      }),
      JSON.stringify({
        step_index: 7,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-03T10:00:07Z",
        content: "Task: conv-1/task-4\nStatus: DONE",
      }),
    ].join("\n");

    const parsed = parseParentTranscript(lines, "conv-1");
    assert.equal(parsed.backgroundTasks.length, 0);
    assert.deepEqual(parsed.workflows, [
      {
        id: "conv-1/task-4",
        taskId: "conv-1/task-4",
        description: "Status polled",
        script: "pass",
        scriptPath: undefined,
        status: "completed",
        phases: [],
        startedAt: "2026-12-03T10:00:02Z",
        finishedAt: "2026-12-03T10:00:07Z",
        logPath: undefined,
      },
      {
        id: "conv-1/task-1",
        taskId: "conv-1/task-1",
        description: "Orphan ok",
        status: "completed",
        currentPhase: "Done",
        phases: [{ name: "Done", logs: [], agents: [] }],
        startedAt: "2026-12-03T10:00:00Z",
        finishedAt: "2026-12-03T10:00:05Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-1.log",
      },
      {
        id: "conv-1/task-2",
        taskId: "conv-1/task-2",
        description: "Orphan fail",
        status: "failed",
        phases: [],
        error: "workflow execution failed (line 2): OSError",
        startedAt: "2026-12-03T10:00:01Z",
        finishedAt: "2026-12-03T10:00:06Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-2.log",
      },
    ]);
  });
});

describe("InspectorStore workflow filesystem integration", () => {
  it("streams live workflow log updates, filters watched worker paths, and preserves pre-crash phases", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agy-workflow-test-"));
    try {
      const parentLogs = path.join(root, "conv-parent", ".system_generated", "logs");
      const parentTasks = path.join(root, "conv-parent", ".system_generated", "tasks");
      const runningWorkerLogs = path.join(root, "wf-worker-1", ".system_generated", "logs");
      const doneWorkerLogs = path.join(root, "wf-worker-2", ".system_generated", "logs");
      await mkdir(parentLogs, { recursive: true });
      await mkdir(parentTasks, { recursive: true });
      await mkdir(runningWorkerLogs, { recursive: true });
      await mkdir(doneWorkerLogs, { recursive: true });

      const initialLog = [
        "- [phase] Review",
        "- checking 3 files",
        "- [agent:self] Security worker: running (wf-worker-1)",
        '- [agent:self] Lint worker: done (wf-worker-2): "ok"',
        "- [agent:self] Pending worker: running",
      ].join("\n");
      const workflowLogPath = path.join(parentTasks, "task-20.log");
      await writeFile(workflowLogPath, initialLog, "utf8");

      const runningWorkerTranscript = path.join(runningWorkerLogs, "transcript.jsonl");
      await writeFile(
        runningWorkerTranscript,
        `${JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-03T10:00:05Z",
          tool_calls: [{ name: "read_file", args: { toolSummary: '"Inspect auth.ts"' } }],
        })}\n`,
        "utf8",
      );

      const doneWorkerTranscript = path.join(doneWorkerLogs, "transcript.jsonl");
      await writeFile(
        doneWorkerTranscript,
        `${JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-03T10:00:04Z",
          response: "No lint errors.",
        })}\n`,
        "utf8",
      );

      const parentTranscriptPath = path.join(parentLogs, "transcript.jsonl");
      await writeFile(
        parentTranscriptPath,
        `${[
          JSON.stringify({
            step_index: 1,
            type: "PLANNER_RESPONSE",
            status: "DONE",
            created_at: "2026-12-03T10:00:00Z",
            tool_calls: [
              {
                name: "run_workflow",
                args: {
                  Description: '"Security audit"',
                  Script: '"phase(\\"Review\\")"',
                },
              },
            ],
          }),
          JSON.stringify({
            step_index: 2,
            type: "GENERIC",
            status: "RUNNING",
            created_at: "2026-12-03T10:00:01Z",
            content: `Tool is running as a background task with task id: conv-parent/task-20\nTask Description: Security audit\nTask logs are available at: file://${workflowLogPath}`,
          }),
        ].join("\n")}\n`,
        "utf8",
      );

      const store = new InspectorStore(root);

      const summary = await store.readSummary("agent-1", "wks-1", "conv-parent");
      assert.deepEqual(summary, {
        agentId: "agent-1",
        workspaceId: "wks-1",
        stepsDone: 0,
        stepsTotal: 0,
        activeStepTitle: null,
        runningWorkflows: 1,
        totalWorkflows: 1,
        activeWorkflowDescription: "Security audit",
        activeWorkflowPhase: "Review",
        runningSubagents: 0,
        totalSubagents: 0,
        runningTasks: 0,
        totalTasks: 0,
      });

      const liveSnapshot = await store.readSnapshot("agent-1", "conv-parent");
      assert.equal(liveSnapshot.workflows.length, 1);
      const liveWf = liveSnapshot.workflows[0];
      assert.equal(liveWf.status, "running");
      assert.equal(liveWf.currentPhase, "Review");
      assert.equal(liveWf.logPath, workflowLogPath);
      assert.equal(liveWf.phases[0].logs[0], "checking 3 files");
      assert.equal(liveWf.phases[0].agents[0].stepCount, 1);
      assert.equal(liveWf.phases[0].agents[0].lastActivity, "read_file (Inspect auth.ts)");
      assert.equal(liveWf.phases[0].agents[1].stepCount, 1);
      assert.equal(liveWf.phases[0].agents[1].lastActivity, "No lint errors.");

      // Only the running worker with a conversationId should be watched (not done worker or unassigned).
      assert.deepEqual(store.watchedPaths(liveSnapshot).sort(), [
        parentTranscriptPath,
        workflowLogPath,
        runningWorkerTranscript,
      ].sort());

      const rawTaskLog = await store.readTaskLog("conv-parent", "conv-parent/task-20");
      assert.deepEqual(rawTaskLog, {
        logPath: workflowLogPath,
        logTail: initialLog,
      });

      // Append a new phase while still running to verify workflowLogCache invalidation.
      await appendFile(workflowLogPath, "\n- [phase] Verify\n- running checks\n", "utf8");
      const updatedSummary = await store.readSummary("agent-1", "wks-1", "conv-parent");
      assert.equal(updatedSummary.activeWorkflowPhase, "Verify");
      const updatedSnapshot = await store.readSnapshot("agent-1", "conv-parent");
      assert.equal(updatedSnapshot.workflows[0].currentPhase, "Verify");
      assert.equal(updatedSnapshot.workflows[0].phases.length, 2);

      // Simulate workflow failure: SYSTEM_MESSAGE carries only traceback, while task-20.log retains phases.
      await appendFile(
        parentTranscriptPath,
        `${JSON.stringify({
          step_index: 3,
          type: "SYSTEM_MESSAGE",
          status: "DONE",
          created_at: "2026-12-03T10:00:20Z",
          content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-03T10:00:20Z sender=conv-parent/task-20 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-parent/task-20" failed with result:\nEncountered error in tool execution: workflow execution failed (line 9): RuntimeError: crash\nLog: file://${workflowLogPath}\n</SYSTEM_MESSAGE>`,
        })}\n`,
        "utf8",
      );

      const failedSnapshot = await store.readSnapshot("agent-1", "conv-parent");
      const failedWf = failedSnapshot.workflows[0];
      assert.equal(failedWf.status, "failed");
      assert.equal(failedWf.error, "workflow execution failed (line 9): RuntimeError: crash");
      assert.equal(failedWf.finishedAt, "2026-12-03T10:00:20Z");
      assert.equal(failedWf.currentPhase, "Verify");
      assert.equal(failedWf.phases.length, 2);
      assert.equal(failedWf.phases[0].agents[0].status, "cancelled");
      assert.equal(failedWf.phases[0].agents[0].stepCount, 1);
      assert.equal(failedWf.phases[0].agents[0].lastActivity, "read_file (Inspect auth.ts)");
      assert.equal(failedWf.phases[0].agents[1].status, "done");
      assert.equal(failedWf.phases[0].agents[2].status, "cancelled");
      assert.deepEqual(store.watchedPaths(failedSnapshot), [parentTranscriptPath]);

      const terminalSummary = await store.readSummary("agent-1", "wks-1", "conv-parent");
      assert.equal(terminalSummary.runningWorkflows, 0);
      assert.equal(terminalSummary.totalWorkflows, 1);
      assert.equal(terminalSummary.activeWorkflowDescription, null);
      assert.equal(terminalSummary.activeWorkflowPhase, null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("blocks out-of-root workflow log paths, handles missing files, and normalizes cancelled workflow workers", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agy-workflow-sec-"));
    try {
      const parentLogs = path.join(root, "conv-sec", ".system_generated", "logs");
      const parentTasks = path.join(root, "conv-sec", ".system_generated", "tasks");
      await mkdir(parentLogs, { recursive: true });
      await mkdir(parentTasks, { recursive: true });

      const cancelledLogPath = path.join(parentTasks, "task-3.log");
      await writeFile(
        cancelledLogPath,
        "- [phase] Cleanup\n- [agent:self] Missing child: running (no-transcript-child)\n",
        "utf8",
      );

      const parentTranscriptPath = path.join(parentLogs, "transcript.jsonl");
      await writeFile(
        parentTranscriptPath,
        `${[
          JSON.stringify({
            step_index: 1,
            type: "PLANNER_RESPONSE",
            status: "DONE",
            created_at: "2026-12-03T10:00:00Z",
            tool_calls: [
              { name: "run_workflow", args: { Description: '"Unsafe log"', Script: '"pass"' } },
              { name: "run_workflow", args: { Description: '"Missing log"', Script: '"pass"' } },
              { name: "run_workflow", args: { Description: '"Cancelled wf"', Script: '"pass"' } },
            ],
          }),
          JSON.stringify({
            step_index: 2,
            type: "GENERIC",
            status: "RUNNING",
            created_at: "2026-12-03T10:00:01Z",
            content:
              "Tool is running as a background task with task id: conv-sec/task-1\nTask Description: Unsafe log\nTask logs are available at: file:///etc/passwd",
          }),
          JSON.stringify({
            step_index: 3,
            type: "GENERIC",
            status: "RUNNING",
            created_at: "2026-12-03T10:00:02Z",
            content: `Tool is running as a background task with task id: conv-sec/task-2\nTask Description: Missing log\nTask logs are available at: file://${path.join(parentTasks, "does-not-exist.log")}`,
          }),
          JSON.stringify({
            step_index: 4,
            type: "GENERIC",
            status: "RUNNING",
            created_at: "2026-12-03T10:00:03Z",
            content: `Tool is running as a background task with task id: conv-sec/task-3\nTask Description: Cancelled wf\nTask logs are available at: file://${cancelledLogPath}`,
          }),
          JSON.stringify({
            step_index: 5,
            type: "PLANNER_RESPONSE",
            status: "DONE",
            created_at: "2026-12-03T10:00:04Z",
            tool_calls: [{ name: "manage_task", args: { Action: '"kill"', TaskId: '"conv-sec/task-3"' } }],
          }),
        ].join("\n")}\n`,
        "utf8",
      );

      const store = new InspectorStore(root);
      const snapshot = await store.readSnapshot("agent-1", "conv-sec");

      assert.equal(snapshot.workflows[0].logPath, undefined);
      assert.deepEqual(snapshot.workflows[0].phases, []);
      assert.deepEqual(await store.readTaskLog("conv-sec", "conv-sec/task-1"), {
        logTail: "",
        logPath: null,
      });

      assert.equal(snapshot.workflows[1].logPath, path.join(parentTasks, "does-not-exist.log"));
      assert.deepEqual(snapshot.workflows[1].phases, []);

      assert.equal(snapshot.workflows[2].status, "cancelled");
      assert.equal(snapshot.workflows[2].phases[0].agents[0].status, "cancelled");
      assert.equal(snapshot.workflows[2].phases[0].agents[0].stepCount, 0);

      // Unsafe path must never appear in watchedPaths.
      const watched = store.watchedPaths(snapshot);
      assert.ok(!watched.includes("/etc/passwd"));
      assert.deepEqual(
        watched.sort(),
        [parentTranscriptPath, path.join(parentTasks, "does-not-exist.log")].sort(),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
