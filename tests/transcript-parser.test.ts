import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { InspectorStore, readLogTail } from "../server/inspector-store.ts";
import {
  extractAgyConversationId,
  resolveBrainPaths,
  resolveSafeFileUriPath,
} from "../server/session-id.ts";
import {
  parseChildSubagentTranscript,
  parseParentTranscript,
} from "../server/transcript-parser.ts";

describe("session-id resolution", () => {
  it("extracts conversation IDs from plugin JSON, legacy JSON, and plain UUIDs", () => {
    assert.equal(
      extractAgyConversationId(
        'plugin:{"version":1,"data":{"sessionId":"11111111-2222-4333-8444-555555555555"}}',
      ),
      "11111111-2222-4333-8444-555555555555",
    );
    assert.equal(
      extractAgyConversationId('{"version":1,"data":{"conversationId":"abc-123"}}'),
      "abc-123",
    );
    assert.equal(extractAgyConversationId("plain-id-42"), "plain-id-42");
    assert.equal(extractAgyConversationId(null), null);
    assert.equal(extractAgyConversationId("   "), null);
    assert.equal(extractAgyConversationId("{invalid"), null);
    assert.equal(extractAgyConversationId(".starts-with-dot"), null);
  });

  it("validates brain paths and rejects unsafe file URIs", () => {
    assert.equal(extractAgyConversationId("../etc/passwd"), null);
    assert.equal(extractAgyConversationId('plugin:{"data":{"sessionId":"../evil"}}'), null);
    assert.equal(resolveBrainPaths("../evil", "/tmp/brain"), null);

    assert.deepEqual(resolveBrainPaths("conv-1", "/tmp/brain"), {
      conversationDir: "/tmp/brain/conv-1",
      transcriptPath: "/tmp/brain/conv-1/.system_generated/logs/transcript.jsonl",
      tasksDir: "/tmp/brain/conv-1/.system_generated/tasks",
    });

    assert.equal(
      resolveSafeFileUriPath("file:///tmp/brain/conv-1/.system_generated/tasks/t.log", "/tmp/brain"),
      "/tmp/brain/conv-1/.system_generated/tasks/t.log",
    );
    assert.equal(resolveSafeFileUriPath("file:///tmp/brain/%2e%2e/etc/passwd", "/tmp/brain"), null);
    assert.equal(resolveSafeFileUriPath("file:///tmp/brain/%E0%A4%A", "/tmp/brain"), null);
    assert.equal(resolveSafeFileUriPath("/tmp/brain-evil/file.log", "/tmp/brain"), null);
    assert.equal(resolveSafeFileUriPath("/tmp/brain", "/tmp/brain"), null);
    assert.equal(resolveSafeFileUriPath("relative/path.log", "/tmp/brain"), null);
  });
});

describe("transcript parser", () => {
  it("parses steps, subagents, and background tasks across their full lifecycles", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:00:00Z",
        tool_calls: [
          {
            name: "update_steps",
            args: {
              steps: JSON.stringify([
                { title: "Build server", status: "in_progress" },
                { title: "Run tests", status: "pending" },
              ]),
            },
          },
          {
            name: "invoke_subagent",
            args: {
              Role: '"Code Reviewer"',
              TypeName: '"research"',
              Model: '"flash"',
              Prompt: '"Check edge cases"',
            },
          },
          {
            name: "run_command",
            args: {
              CommandLine: '"npm test"',
              toolSummary: '"Run test suite"',
              IsDaemon: "false",
            },
          },
          {
            name: "run_command",
            args: {
              CommandLine: '"npm run dev"',
              toolSummary: '"Start dev server"',
              IsDaemon: "true",
            },
          },
          {
            name: "schedule",
            args: {
              CronExpression: '"*/5 * * * *"',
              Prompt: '"Poll CI status"',
            },
          },
          {
            name: "schedule",
            args: {
              DurationSeconds: "30",
              Prompt: '"Check build"',
            },
          },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-02T10:00:02Z",
        content:
          'Created the following subagent:\n{\n  "conversationId": "child-sub-1",\n  "logAbsoluteUri": "file:///tmp/brain/child-sub-1/.system_generated/logs/transcript.jsonl"\n}',
      }),
      JSON.stringify({
        step_index: 3,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-02T10:00:03Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-3\nTask Description: npm test\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-3.log",
      }),
      JSON.stringify({
        step_index: 4,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-02T10:00:04Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-4\nTask Description: npm run dev\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-4.log",
      }),
      JSON.stringify({
        step_index: 5,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-02T10:00:05Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-5\nTask Description: Cron: */5 * * * *, Prompt: Poll CI status\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-5.log",
      }),
      JSON.stringify({
        step_index: 6,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-02T10:00:06Z",
        content:
          "Tool is running as a background task with task id: conv-1/task-6\nTask Description: Timer: 30s, Prompt: Check build\nTask logs are available at: file:///tmp/brain/conv-1/.system_generated/tasks/task-6.log",
      }),
      JSON.stringify({
        step_index: 7,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-02T10:01:00Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:01:00Z sender=conv-1/task-3 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-3" finished with result:\nCommand exited with code 1.\n</SYSTEM_MESSAGE>',
      }),
      JSON.stringify({
        step_index: 8,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-02T10:01:05Z",
        content:
          "<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:01:05Z sender=conv-1/task-6 priority=MESSAGE_PRIORITY_HIGH content=Check build\n</SYSTEM_MESSAGE>",
      }),
      JSON.stringify({
        step_index: 9,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-02T10:01:10Z",
        content:
          "<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:01:10Z sender=child-sub-1 priority=MESSAGE_PRIORITY_HIGH content=Found 2 issues in parser.\n</SYSTEM_MESSAGE>",
      }),
      JSON.stringify({
        step_index: 10,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:02:00Z",
        tool_calls: [
          {
            name: "update_steps",
            args: {
              steps: JSON.stringify([
                { title: "Build server", status: "done" },
                { title: "Run tests", status: "in_progress" },
              ]),
            },
          },
          {
            name: "manage_task",
            args: { Action: '"kill"', TaskId: '"conv-1/task-4"' },
          },
        ],
      }),
      '{"truncated_partial_line": ',
    ].join("\n");

    const parsed = parseParentTranscript(lines, "conv-1");

    assert.deepEqual(parsed.steps, [
      { title: "Build server", status: "done" },
      { title: "Run tests", status: "in_progress" },
    ]);

    assert.deepEqual(parsed.subagents, [
      {
        conversationId: "child-sub-1",
        role: "Code Reviewer",
        typeName: "research",
        model: "flash",
        prompt: "Check edge cases",
        status: "completed",
        startedAt: "2026-12-02T10:00:00Z",
        updatedAt: "2026-12-02T10:01:10Z",
        stepCount: 0,
        recentSteps: [],
        logPath: "file:///tmp/brain/child-sub-1/.system_generated/logs/transcript.jsonl",
        finalReply: "Found 2 issues in parser.",
      },
    ]);

    assert.deepEqual(parsed.backgroundTasks, [
      {
        taskId: "conv-1/task-3",
        kind: "command",
        description: "npm test",
        command: "npm test",
        status: "failed",
        exitCode: 1,
        startedAt: "2026-12-02T10:00:00Z",
        finishedAt: "2026-12-02T10:01:00Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-3.log",
      },
      {
        taskId: "conv-1/task-4",
        kind: "daemon",
        description: "npm run dev",
        command: "npm run dev",
        status: "cancelled",
        startedAt: "2026-12-02T10:00:00Z",
        finishedAt: "2026-12-02T10:02:00Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-4.log",
      },
      {
        taskId: "conv-1/task-5",
        kind: "cron",
        description: "Cron: */5 * * * *, Prompt: Poll CI status",
        command: undefined,
        status: "running",
        startedAt: "2026-12-02T10:00:00Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-5.log",
      },
      {
        taskId: "conv-1/task-6",
        kind: "timer",
        description: "Timer: 30s, Prompt: Check build",
        command: undefined,
        status: "completed",
        startedAt: "2026-12-02T10:00:00Z",
        finishedAt: "2026-12-02T10:01:05Z",
        logPath: "file:///tmp/brain/conv-1/.system_generated/tasks/task-6.log",
      },
    ]);
  });

  it("ignores quoted subagent and background task output inside command stdout even with matching pending calls", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        tool_calls: [
          { name: "invoke_subagent", args: { Role: '"Real Reviewer"', TypeName: '"research"' } },
          { name: "run_command", args: { CommandLine: '"cat log.txt"', IsDaemon: "false" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "DONE",
        content:
          'Created At: 2026-12-02T10:00:00Z\nCompleted At: 2026-12-02T10:00:01Z\nCommand exited with code 0.\n\nCommand output:\nCreated the following subagent:\n{"conversationId":"fake-sub"}\nTool is running as a background task with task id: my-conv/task-99\nTask Description: fake',
      }),
    ].join("\n");

    const parsed = parseParentTranscript(lines, "my-conv");
    assert.equal(parsed.subagents.length, 0);
    assert.equal(parsed.backgroundTasks.length, 0);
  });

  it("handles manage_subagents kill/kill_all, send_message resumption, and preserves killed state", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:00:00Z",
        tool_calls: [
          { name: "invoke_subagent", args: { Role: '"Worker A"', TypeName: '"research"' } },
          { name: "invoke_subagent", args: { Role: '"Worker B"', TypeName: '"research"' } },
          { name: "invoke_subagent", args: { Role: '"Worker C"', TypeName: '"research"' } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "DONE",
        content: 'Created the following subagent:\n{"conversationId":"sub-a"}',
      }),
      JSON.stringify({
        step_index: 3,
        type: "GENERIC",
        status: "DONE",
        content: 'Created the following subagent:\n{"conversationId":"sub-b"}',
      }),
      JSON.stringify({
        step_index: 4,
        type: "GENERIC",
        status: "DONE",
        content: 'Created the following subagent:\n{"conversationId":"sub-c"}',
      }),
      JSON.stringify({
        step_index: 5,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        content:
          "<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:00:10Z sender=sub-b priority=MESSAGE_PRIORITY_HIGH content=Need input\n[Message] timestamp=2026-12-02T10:00:11Z sender=sub-c priority=MESSAGE_PRIORITY_HIGH content=Finished early\n</SYSTEM_MESSAGE>",
      }),
      JSON.stringify({
        step_index: 6,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:00:20Z",
        tool_calls: [
          { name: "manage_subagents", args: { Action: '"kill"', ConversationIds: '["sub-a"]' } },
          { name: "send_message", args: { Recipient: '"sub-b"', Message: '"Continue"' } },
          { name: "send_message", args: { Recipient: '"sub-a"', Message: '"Should not revive"' } },
        ],
      }),
      JSON.stringify({
        step_index: 7,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        content:
          "<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:00:25Z sender=sub-a priority=MESSAGE_PRIORITY_HIGH content=Late message\n</SYSTEM_MESSAGE>",
      }),
    ].join("\n");

    const parsed = parseParentTranscript(lines);
    assert.equal(parsed.subagents[0].status, "killed");
    assert.equal(parsed.subagents[1].status, "running");
    assert.equal(parsed.subagents[2].status, "completed");

    const afterKillAll = parseParentTranscript(
      `${lines}\n${JSON.stringify({
        step_index: 8,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:00:30Z",
        tool_calls: [{ name: "manage_subagents", args: { Action: '"kill_all"' } }],
      })}`,
    );
    assert.equal(afterKillAll.subagents[0].status, "killed");
    assert.equal(afterKillAll.subagents[1].status, "killed");
    assert.equal(afterKillAll.subagents[2].status, "completed");
  });

  it("handles task GENERIC status rows, failed system messages, and cross-conversation isolation", () => {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-02T10:00:00Z",
        tool_calls: [
          { name: "run_command", args: { CommandLine: '"echo ok"', IsDaemon: "false" } },
          { name: "run_command", args: { CommandLine: '"false"', IsDaemon: "false" } },
          { name: "run_command", args: { CommandLine: '"sleep 5"', IsDaemon: "false" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "RUNNING",
        content:
          "Tool is running as a background task with task id: conv-1/task-1\nTask Description: echo ok",
      }),
      JSON.stringify({
        step_index: 3,
        type: "GENERIC",
        status: "RUNNING",
        content:
          "Tool is running as a background task with task id: conv-1/task-2\nTask Description: false",
      }),
      JSON.stringify({
        step_index: 4,
        type: "GENERIC",
        status: "RUNNING",
        content:
          "Tool is running as a background task with task id: conv-1/task-3\nTask Description: sleep 5",
      }),
      JSON.stringify({
        step_index: 5,
        type: "GENERIC",
        status: "RUNNING",
        content:
          "Tool is running as a background task with task id: other-conv/task-9\nTask Description: foreign",
      }),
      JSON.stringify({
        step_index: 6,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-02T10:00:10Z",
        content:
          '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-02T10:00:10Z sender=conv-1/task-1 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-1" finished with result:\nCommand exited with code 0.\n[Message] timestamp=2026-12-02T10:00:11Z sender=conv-1/task-2 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-1/task-2" failed with result:\nProcess terminated unexpectedly\n</SYSTEM_MESSAGE>',
      }),
      JSON.stringify({
        step_index: 7,
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-02T10:00:12Z",
        content: "Task: conv-1/task-3\nStatus: FAILED",
      }),
    ].join("\n");

    const parsed = parseParentTranscript(lines, "conv-1");
    assert.equal(parsed.backgroundTasks.length, 3);
    assert.equal(parsed.backgroundTasks[0].status, "completed");
    assert.equal(parsed.backgroundTasks[0].exitCode, 0);
    assert.equal(parsed.backgroundTasks[1].status, "failed");
    assert.equal(parsed.backgroundTasks[2].status, "failed");
  });

  it("parses child subagent activity and caps recentSteps at 8 items", () => {
    const rows = Array.from({ length: 10 }, (_, idx) =>
      JSON.stringify({
        step_index: idx + 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: `2026-12-02T10:00:${String(idx).padStart(2, "0")}Z`,
        ...(idx === 8
          ? { thinking: "Checking edge case" }
          : idx === 9
            ? { response: "All checks passed." }
            : { tool_calls: [{ name: "read_file", args: { toolSummary: `"Step ${idx + 1}"` } }] }),
      }),
    ).join("\n");

    const parsed = parseChildSubagentTranscript(rows);
    assert.equal(parsed.stepCount, 10);
    assert.equal(parsed.recentSteps.length, 8);
    assert.deepEqual(parsed.recentSteps[0], {
      stepIndex: 3,
      kind: "tool",
      summary: "read_file (Step 3)",
      status: "DONE",
      timestamp: "2026-12-02T10:00:02Z",
    });
    assert.deepEqual(parsed.recentSteps[6], {
      stepIndex: 9,
      kind: "thinking",
      summary: "Checking edge case",
      status: "DONE",
      timestamp: "2026-12-02T10:00:08Z",
    });
    assert.deepEqual(parsed.recentSteps[7], {
      stepIndex: 10,
      kind: "reply",
      summary: "All checks passed.",
      status: "DONE",
      timestamp: "2026-12-02T10:00:09Z",
    });
    assert.equal(parsed.lastActivity, "All checks passed.");
    assert.equal(parsed.updatedAt, "2026-12-02T10:00:09Z");
    assert.equal(parsed.finalReply, "All checks passed.");
  });
});

describe("InspectorStore filesystem integration", () => {
  it("enriches snapshots, truncates logs, filters watched paths, and invalidates cache on append", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agy-inspector-test-"));
    try {
      const parentLogs = path.join(root, "conv-parent", ".system_generated", "logs");
      const parentTasks = path.join(root, "conv-parent", ".system_generated", "tasks");
      const childLogs = path.join(root, "conv-child", ".system_generated", "logs");
      await mkdir(parentLogs, { recursive: true });
      await mkdir(parentTasks, { recursive: true });
      await mkdir(childLogs, { recursive: true });

      const taskLogPath = path.join(parentTasks, "task-9.log");
      await writeFile(
        taskLogPath,
        "line-1-overflow\nbuilding 10%\rbuilding 100%\nServer ready on :3000\n",
        "utf8",
      );
      assert.equal(
        await readLogTail(taskLogPath, 55),
        "building 100%\nServer ready on :3000",
      );
      assert.equal(await readLogTail(taskLogPath, 38), "Server ready on :3000");
      assert.equal(await readLogTail(path.join(parentTasks, "missing.log")), "");

      const childTranscriptPath = path.join(childLogs, "transcript.jsonl");
      await writeFile(
        childTranscriptPath,
        `${JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-02T10:00:08Z",
          tool_calls: [{ name: "run_command", args: { toolSummary: '"Run vitest"' } }],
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
            created_at: "2026-12-02T10:00:00Z",
            tool_calls: [
              {
                name: "update_steps",
                args: { steps: JSON.stringify([{ title: "Verify UI", status: "in_progress" }]) },
              },
              {
                name: "invoke_subagent",
                args: { Role: '"QA Runner"', TypeName: '"research"', Prompt: '"Run checks"' },
              },
              {
                name: "run_command",
                args: { CommandLine: '"pnpm dev"', IsDaemon: "true" },
              },
            ],
          }),
          JSON.stringify({
            step_index: 2,
            type: "GENERIC",
            status: "DONE",
            content: `Created the following subagent:\n{"conversationId":"conv-child","logAbsoluteUri":"file://${childTranscriptPath}"}`,
          }),
          JSON.stringify({
            step_index: 3,
            type: "GENERIC",
            status: "RUNNING",
            content: `Tool is running as a background task with task id: conv-parent/task-9\nTask Description: pnpm dev\nTask logs are available at: file://${taskLogPath}`,
          }),
        ].join("\n")}\n`,
        "utf8",
      );

      const store = new InspectorStore(root);

      const emptySnap = await store.readSnapshot("agent-1", null);
      assert.equal(emptySnap.sessionId, null);
      assert.deepEqual(emptySnap.steps, []);

      const snapshot = await store.readSnapshot("agent-1", "conv-parent");
      assert.equal(snapshot.agentId, "agent-1");
      assert.equal(snapshot.sessionId, "conv-parent");
      assert.deepEqual(snapshot.steps, [{ title: "Verify UI", status: "in_progress" }]);
      assert.equal(snapshot.subagents.length, 1);
      assert.equal(snapshot.subagents[0].stepCount, 1);
      assert.equal(snapshot.subagents[0].lastActivity, "run_command (Run vitest)");
      assert.equal(snapshot.subagents[0].updatedAt, "2026-12-02T10:00:08Z");
      assert.deepEqual(snapshot.backgroundTasks, [
        {
          taskId: "conv-parent/task-9",
          kind: "daemon",
          description: "pnpm dev",
          command: "pnpm dev",
          status: "running",
          startedAt: "2026-12-02T10:00:00Z",
          logPath: taskLogPath,
          logTail: "line-1-overflow\nbuilding 100%\nServer ready on :3000",
        },
      ]);

      assert.deepEqual(store.watchedPaths(snapshot).sort(), [
        childTranscriptPath,
        parentTranscriptPath,
        taskLogPath,
      ].sort());

      const taskLog = await store.readTaskLog("conv-parent", "conv-parent/task-9");
      assert.deepEqual(taskLog, {
        logTail: "line-1-overflow\nbuilding 100%\nServer ready on :3000",
        logPath: taskLogPath,
      });
      assert.deepEqual(await store.readTaskLog("conv-parent", "conv-parent/task-unknown"), {
        logTail: "",
        logPath: null,
      });

      const summary = await store.readSummary("agent-1", "wks-1", "conv-parent");
      assert.deepEqual(summary, {
        agentId: "agent-1",
        workspaceId: "wks-1",
        stepsDone: 0,
        stepsTotal: 1,
        activeStepTitle: "Verify UI",
        runningWorkflows: 0,
        totalWorkflows: 0,
        activeWorkflowDescription: null,
        activeWorkflowPhase: null,
        runningSubagents: 1,
        totalSubagents: 1,
        runningTasks: 1,
        totalTasks: 1,
      });

      // Append a cancellation event to verify parentCache invalidates on file change.
      await appendFile(
        parentTranscriptPath,
        `${JSON.stringify({
          step_index: 4,
          type: "GENERIC",
          status: "DONE",
          created_at: "2026-12-02T10:01:00Z",
          content: 'Task "conv-parent/task-9" cancelled.',
        })}\n`,
        "utf8",
      );
      const updated = await store.readSnapshot("agent-1", "conv-parent");
      assert.equal(updated.backgroundTasks[0].status, "cancelled");
      assert.deepEqual(store.watchedPaths(updated).sort(), [
        childTranscriptPath,
        parentTranscriptPath,
      ].sort());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
