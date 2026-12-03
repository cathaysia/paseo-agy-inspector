import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { Icon, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  getTaskLogRpc,
  stopSubagentRpc,
  stopTaskRpc,
  watchAgentInspectorSub,
} from "../shared/contracts";
import { countCompletedSteps } from "../shared/parsers";
import type {
  AgentInspectorSnapshot,
  BackgroundTaskItem,
  SubagentItem,
} from "../shared/schemas";
import {
  resolveInspectorContainerWidth,
  resolveRunningColor,
  resolveWorkflowLayout,
} from "./presentation";
import { getAgentSnapshot } from "./snapshot-store";
import { StatusRing, TaskListRow } from "./status-indicators";
import { WorkflowCard } from "./workflow-card";

export type InspectorTab = "tasks" | "workflows" | "subagents" | "background";

export interface InspectorViewProps {
  agentId: string;
  workspaceId: string;
  theme: PluginTheme;
  mode: "popover" | "panel";
  compact?: boolean;
  section?: InspectorTab;
  onClose?: () => void;
  onPinPanel?: () => void;
}

function defaultTab(snapshot: AgentInspectorSnapshot | null): InspectorTab {
  if (!snapshot) return "tasks";
  if (snapshot.workflows.some((w) => w.status === "running")) return "workflows";
  if (snapshot.subagents.some((s) => s.status === "running")) return "subagents";
  if (snapshot.backgroundTasks.some((t) => t.status === "running")) return "background";
  if (snapshot.steps.length > 0) return "tasks";
  if (snapshot.workflows.length > 0) return "workflows";
  if (snapshot.subagents.length > 0) return "subagents";
  if (snapshot.backgroundTasks.length > 0) return "background";
  return "tasks";
}

function statusBadgeColors(
  status: string,
  theme: PluginTheme,
  runningColor: string,
): { bg: string; fg: string; label: string } {
  switch (status) {
    case "running":
      return { bg: theme.colors.surface2, fg: runningColor, label: "Running" };
    case "completed":
      return { bg: theme.colors.surface2, fg: theme.colors.statusSuccess, label: "Done" };
    case "failed":
      return { bg: theme.colors.surface2, fg: theme.colors.statusDanger, label: "Failed" };
    case "killed":
    case "cancelled":
      return { bg: theme.colors.surface2, fg: theme.colors.foregroundMuted, label: "Stopped" };
    default:
      return { bg: theme.colors.surface2, fg: theme.colors.foregroundMuted, label: status };
  }
}

function taskKindLabel(kind: BackgroundTaskItem["kind"]): string {
  switch (kind) {
    case "command":
      return "Shell";
    case "daemon":
      return "Daemon";
    case "timer":
      return "Timer";
    case "cron":
      return "Cron";
    default:
      return "Task";
  }
}

function sortRunningFirst<T extends { status: string }>(items: readonly T[]): T[] {
  const running: T[] = [];
  const rest: T[] = [];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.status === "running") running.push(item);
    else rest.push(item);
  }
  return [...running, ...rest];
}

export function InspectorView({
  agentId,
  theme,
  mode,
  compact = false,
  section,
  onClose,
  onPinPanel,
}: InspectorViewProps) {
  const [rawSnapshot, setRawSnapshot] = useState<AgentInspectorSnapshot | null>(() =>
    getAgentSnapshot(agentId),
  );
  const snapshot = rawSnapshot?.agentId === agentId ? rawSnapshot : getAgentSnapshot(agentId);
  const [selectedTab, setSelectedTab] = useState<InspectorTab | null>(null);
  const [expandedWorkflows, setExpandedWorkflows] = useState<Record<string, boolean>>({});
  const [expandedSubagents, setExpandedSubagents] = useState<Record<string, boolean>>({});
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({});
  const [fullLogs, setFullLogs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const toast = useToast();
  const fetchTaskLog = useRpc(getTaskLogRpc);
  const stopTask = useRpc(stopTaskRpc);
  const stopSubagent = useRpc(stopSubagentRpc);

  const subscriptionInput = useMemo(() => ({ agentId }), [agentId]);
  const subState = useSubscription(watchAgentInspectorSub, subscriptionInput, (event) => {
    setRawSnapshot(event);
  });

  const activeTab = section ?? selectedTab ?? defaultTab(snapshot);
  const steps = snapshot?.steps ?? [];
  const workflows = useMemo(
    () => sortRunningFirst(snapshot?.workflows ?? []),
    [snapshot?.workflows],
  );
  const subagents = useMemo(
    () => sortRunningFirst(snapshot?.subagents ?? []),
    [snapshot?.subagents],
  );
  const tasks = useMemo(
    () => sortRunningFirst(snapshot?.backgroundTasks ?? []),
    [snapshot?.backgroundTasks],
  );

  const stepsDone = countCompletedSteps(steps);
  const hasInProgressSteps = steps.some((step) => step.status === "in_progress");
  const runningWorkflows = workflows.filter((w) => w.status === "running").length;
  const runningSubagents = subagents.filter((s) => s.status === "running").length;
  const runningTasks = tasks.filter((t) => t.status === "running").length;
  const runningColor = resolveRunningColor(theme);

  const handleLoadLog = useCallback(
    async (taskId: string) => {
      try {
        const res = await fetchTaskLog({ agentId, taskId });
        setFullLogs((prev) => ({ ...prev, [taskId]: res.logTail }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load task log");
      }
    },
    [agentId, fetchTaskLog, toast],
  );

  const handleToggleTask = useCallback(
    (task: BackgroundTaskItem) => {
      const next = !expandedTasks[task.taskId];
      setExpandedTasks((prev) => ({ ...prev, [task.taskId]: next }));
      if (next && task.logPath) {
        void handleLoadLog(task.taskId);
      }
    },
    [expandedTasks, handleLoadLog],
  );

  const handleStopTask = useCallback(
    async (taskId: string) => {
      setBusyId(taskId);
      try {
        const res = await stopTask({ agentId, taskId });
        toast.show(res.message, { variant: res.ok ? "info" : "warning" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to stop task");
      } finally {
        setBusyId(null);
      }
    },
    [agentId, stopTask, toast],
  );

  const handleStopSubagent = useCallback(
    async (conversationId: string) => {
      setBusyId(conversationId);
      try {
        const res = await stopSubagent({ agentId, conversationId });
        toast.show(res.message, { variant: res.ok ? "info" : "warning" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to stop subagent");
      } finally {
        setBusyId(null);
      }
    },
    [agentId, stopSubagent, toast],
  );

  const styles = useMemo(
    () => ({
      container: {
        flex: mode === "panel" ? 1 : undefined,
        width: resolveInspectorContainerWidth(mode, compact),
        maxWidth: mode === "popover" ? ("100%" as const) : undefined,
        minWidth: 0,
        backgroundColor: mode === "panel" ? theme.colors.surface0 : undefined,
        padding: mode === "panel" ? 14 : 0,
        gap: 10,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
        minWidth: 0,
      },
      headerTitleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flex: 1,
        minWidth: 0,
      },
      title: {
        color: theme.colors.foreground,
        fontSize: 14,
        fontWeight: "600" as const,
        flexShrink: 1,
      },
      headerActions: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flexShrink: 0,
      },
      iconButton: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: theme.colors.surface2,
      },
      iconButtonText: {
        color: theme.colors.foreground,
        fontSize: 11,
      },
      tabs: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 6,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        paddingBottom: 8,
      },
      tab: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 7,
        backgroundColor: theme.colors.surface1,
      },
      tabActive: {
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.accent,
      },
      tabText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      tabTextActive: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      scroll: {
        flex: 1,
      },
      list: {
        gap: 8,
        paddingBottom: mode === "panel" ? 12 : 2,
        minWidth: 0,
      },
      empty: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        paddingVertical: 14,
        textAlign: "center" as const,
      },
      loadingRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 8,
        paddingVertical: 14,
      },
      card: {
        gap: 6,
        padding: 10,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        minWidth: 0,
      },
      cardRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
        minWidth: 0,
      },
      cardTitleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flex: 1,
        minWidth: 0,
      },
      cardTitle: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "600" as const,
        flex: 1,
      },
      metaText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        lineHeight: 17,
      },
      pill: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        flexShrink: 0,
      },
      pillText: {
        fontSize: 11,
        fontWeight: "600" as const,
      },
      progressTrack: {
        height: 3,
        borderRadius: 2,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden" as const,
        marginBottom: 4,
      },
      progressFill: {
        height: 3,
        borderRadius: 2,
        backgroundColor:
          stepsDone === steps.length && steps.length > 0
            ? theme.colors.statusSuccess
            : runningColor,
      },
      taskList: {
        gap: 2,
        paddingBottom: mode === "panel" ? 12 : 2,
      },
      stepRow: {
        minHeight: 32,
        justifyContent: "center" as const,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 6,
      },
      stepRowActive: {
        backgroundColor: theme.colors.surface2,
      },
      logBox: {
        padding: 8,
        borderRadius: 6,
        backgroundColor: theme.colors.surface0,
        borderWidth: 1,
        borderColor: theme.colors.border,
        minWidth: 0,
      },
      logText: {
        color: theme.colors.foreground,
        fontSize: 11,
        lineHeight: 16,
        fontFamily: "monospace",
      },
      actionBar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        paddingTop: 2,
      },
      dangerButton: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
      },
      dangerText: {
        color: theme.colors.statusDanger,
        fontSize: 11,
        fontWeight: "600" as const,
      },
    }),
    [mode, compact, theme, stepsDone, steps.length, runningColor],
  );

  const tabItems: { id: InspectorTab; label: string; icon: string; running: boolean }[] = [
    {
      id: "tasks",
      label: steps.length > 0 ? `Tasks ${stepsDone}/${steps.length}` : "Tasks",
      icon: "ListChecks",
      running: hasInProgressSteps,
    },
    {
      id: "workflows",
      label:
        runningWorkflows > 0
          ? `Workflows ${runningWorkflows}/${workflows.length}`
          : workflows.length > 0
            ? `Workflows (${workflows.length})`
            : "Workflows",
      icon: "Workflow",
      running: runningWorkflows > 0,
    },
    {
      id: "subagents",
      label:
        runningSubagents > 0
          ? `Subagents ${runningSubagents}/${subagents.length}`
          : subagents.length > 0
            ? `Subagents (${subagents.length})`
            : "Subagents",
      icon: "Bot",
      running: runningSubagents > 0,
    },
    {
      id: "background",
      label:
        runningTasks > 0
          ? `Background ${runningTasks}/${tasks.length}`
          : tasks.length > 0
            ? `Background (${tasks.length})`
            : "Background",
      icon: "Terminal",
      running: runningTasks > 0,
    },
  ];

  const renderTasks = () => {
    if (steps.length === 0) {
      return <Text style={styles.empty}>No checklist steps recorded for this session yet.</Text>;
    }
    const ratio = Math.round((stepsDone / steps.length) * 100);
    return (
      <View style={styles.taskList}>
        {mode === "panel" ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${ratio}%` }]} />
          </View>
        ) : null}
        {steps.map((step, index) => (
          <View
            key={`${index}:${step.title}`}
            style={[styles.stepRow, step.status === "in_progress" ? styles.stepRowActive : null]}
          >
            <TaskListRow step={step} theme={theme} animateInProgress />
          </View>
        ))}
      </View>
    );
  };

  const renderSubagentCard = (sub: SubagentItem) => {
    const expanded = Boolean(expandedSubagents[sub.conversationId]);
    const badge = statusBadgeColors(sub.status, theme, runningColor);
    const isRunning = sub.status === "running";
    return (
      <View key={sub.conversationId} style={styles.card}>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            setExpandedSubagents((prev) => ({
              ...prev,
              [sub.conversationId]: !prev[sub.conversationId],
            }))
          }
          style={styles.cardRow}
        >
          <View style={styles.cardTitleRow}>
            {isRunning ? (
              <StatusRing
                color={runningColor}
                ringSize={12}
                frameSize={16}
                accessibilityLabel={`Running subagent: ${sub.role}`}
              />
            ) : (
              <Icon name="Bot" size={14} color={badge.fg} />
            )}
            <Text style={styles.cardTitle} numberOfLines={1}>
              {sub.role}
            </Text>
          </View>
          <View style={[styles.pill, { backgroundColor: badge.bg }]}>
            <Text style={[styles.pillText, { color: badge.fg }]}>{badge.label}</Text>
          </View>
        </Pressable>

        <Text style={styles.metaText} numberOfLines={1}>
          {sub.typeName}
          {sub.model ? ` · ${sub.model}` : ""} · {sub.stepCount} steps
        </Text>

        {sub.lastActivity ? (
          <Text style={styles.metaText} numberOfLines={2}>
            {sub.lastActivity}
          </Text>
        ) : null}

        {expanded ? (
          <View style={{ gap: 6, paddingTop: 4 }}>
            {sub.recentSteps.length > 0 ? (
              <View style={styles.logBox}>
                {sub.recentSteps.map((step) => (
                  <Text
                    key={`${step.stepIndex}:${step.summary}`}
                    style={styles.logText}
                    numberOfLines={2}
                  >
                    #{step.stepIndex} [{step.kind}] {step.summary}
                  </Text>
                ))}
              </View>
            ) : null}
            {sub.finalReply ? (
              <View style={styles.logBox}>
                <Text style={styles.metaText} numberOfLines={10}>
                  {sub.finalReply}
                </Text>
              </View>
            ) : null}
            <View style={styles.actionBar}>
              <Pressable
                accessibilityRole="button"
                style={styles.iconButton}
                onPress={() => {
                  void copyText(sub.conversationId).then(
                    () => toast.show("Copied subagent ID"),
                    () => toast.error("Failed to copy ID"),
                  );
                }}
              >
                <Icon name="Copy" size={12} color={theme.colors.foreground} />
                <Text style={styles.iconButtonText}>Copy ID</Text>
              </Pressable>
              {sub.status === "running" ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId === sub.conversationId}
                  style={styles.dangerButton}
                  onPress={() => void handleStopSubagent(sub.conversationId)}
                >
                  <Icon name="Square" size={11} color={theme.colors.statusDanger} />
                  <Text style={styles.dangerText}>
                    {busyId === sub.conversationId ? "Stopping..." : "Stop"}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const renderTaskCard = (task: BackgroundTaskItem) => {
    const expanded = Boolean(expandedTasks[task.taskId]);
    const badge = statusBadgeColors(task.status, theme, runningColor);
    const isRunning = task.status === "running";
    const logContent = fullLogs[task.taskId] ?? task.logTail ?? "";
    return (
      <View key={task.taskId} style={styles.card}>
        <Pressable
          accessibilityRole="button"
          onPress={() => handleToggleTask(task)}
          style={styles.cardRow}
        >
          <View style={styles.cardTitleRow}>
            {isRunning ? (
              <StatusRing
                color={runningColor}
                ringSize={12}
                frameSize={16}
                accessibilityLabel={`Running task: ${task.command || task.description}`}
              />
            ) : (
              <Icon
                name={task.kind === "timer" || task.kind === "cron" ? "Clock" : "Terminal"}
                size={14}
                color={badge.fg}
              />
            )}
            <Text style={styles.cardTitle} numberOfLines={1}>
              {task.command || task.description}
            </Text>
          </View>
          <View style={[styles.pill, { backgroundColor: badge.bg }]}>
            <Text style={[styles.pillText, { color: badge.fg }]}>
              {badge.label}
              {task.exitCode !== undefined && task.exitCode !== 0 ? ` (${task.exitCode})` : ""}
            </Text>
          </View>
        </Pressable>

        <Text style={styles.metaText} numberOfLines={1}>
          {taskKindLabel(task.kind)} · {task.taskId.split("/").pop()}
        </Text>

        {expanded ? (
          <View style={{ gap: 6, paddingTop: 4 }}>
            {logContent ? (
              <View style={styles.logBox}>
                <Text style={styles.logText} numberOfLines={18}>
                  {logContent}
                </Text>
              </View>
            ) : (
              <Text style={styles.metaText}>No log output available.</Text>
            )}
            <View style={styles.actionBar}>
              {task.logPath ? (
                <Pressable
                  accessibilityRole="button"
                  style={styles.iconButton}
                  onPress={() => void handleLoadLog(task.taskId)}
                >
                  <Icon name="RefreshCw" size={12} color={theme.colors.foreground} />
                  <Text style={styles.iconButtonText}>Refresh log</Text>
                </Pressable>
              ) : null}
              {logContent ? (
                <Pressable
                  accessibilityRole="button"
                  style={styles.iconButton}
                  onPress={() => {
                    void copyText(logContent).then(
                      () => toast.show("Copied log output"),
                      () => toast.error("Failed to copy log"),
                    );
                  }}
                >
                  <Icon name="Copy" size={12} color={theme.colors.foreground} />
                  <Text style={styles.iconButtonText}>Copy log</Text>
                </Pressable>
              ) : null}
              {task.status === "running" ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId === task.taskId}
                  style={styles.dangerButton}
                  onPress={() => void handleStopTask(task.taskId)}
                >
                  <Icon name="Square" size={11} color={theme.colors.statusDanger} />
                  <Text style={styles.dangerText}>
                    {busyId === task.taskId ? "Stopping..." : "Stop"}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const renderActiveTab = () => {
    if (snapshot === null && subState.status === "connecting") {
      return (
        <View style={styles.loadingRow}>
          <StatusRing color={runningColor} ringSize={12} frameSize={16} />
          <Text style={styles.metaText}>Loading…</Text>
        </View>
      );
    }
    if (activeTab === "tasks") return renderTasks();
    if (activeTab === "workflows") {
      const workflowLayout = resolveWorkflowLayout(mode, compact);
      return workflows.length > 0 ? (
        workflows.map((workflow, index) => {
          const defaultExpanded = workflow.status === "running" || index === 0;
          const isExpanded =
            expandedWorkflows[workflow.id] !== undefined
              ? expandedWorkflows[workflow.id]
              : defaultExpanded;
          return (
            <WorkflowCard
              key={workflow.id}
              workflow={workflow}
              theme={theme}
              expanded={isExpanded}
              compact={workflowLayout.narrow}
              defaultViewMode={workflowLayout.defaultViewMode}
              columnWidth={workflowLayout.columnWidth}
              busy={workflow.taskId !== undefined && busyId === workflow.taskId}
              rawLog={workflow.taskId ? fullLogs[workflow.taskId] : undefined}
              onToggle={() =>
                setExpandedWorkflows((prev) => ({
                  ...prev,
                  [workflow.id]: !isExpanded,
                }))
              }
              onRefreshLog={
                workflow.taskId && workflow.logPath
                  ? () => void handleLoadLog(workflow.taskId!)
                  : undefined
              }
              onStop={workflow.taskId ? () => void handleStopTask(workflow.taskId!) : undefined}
            />
          );
        })
      ) : (
        <Text style={styles.empty}>No workflows launched in this session.</Text>
      );
    }
    if (activeTab === "subagents") {
      return subagents.length > 0 ? (
        subagents.map(renderSubagentCard)
      ) : (
        <Text style={styles.empty}>No subagents launched in this session.</Text>
      );
    }
    return tasks.length > 0 ? (
      tasks.map(renderTaskCard)
    ) : (
      <Text style={styles.empty}>No background tasks launched in this session.</Text>
    );
  };

  const headerMeta =
    section === "tasks"
      ? {
          icon: "ListChecks",
          title: steps.length > 0 ? `Tasks (${stepsDone}/${steps.length})` : "Tasks",
        }
      : section === "workflows"
        ? {
            icon: "Workflow",
            title: workflows.length > 0 ? `Workflows (${workflows.length})` : "Workflows",
          }
        : section === "subagents"
          ? {
              icon: "Bot",
              title: subagents.length > 0 ? `Subagents (${subagents.length})` : "Subagents",
            }
          : section === "background"
            ? {
                icon: "Terminal",
                title: tasks.length > 0 ? `Background work (${tasks.length})` : "Background work",
              }
            : { icon: "ListChecks", title: "Antigravity Inspector" };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Icon name={headerMeta.icon} size={15} color={theme.colors.foregroundMuted} />
          <Text style={styles.title} numberOfLines={1}>
            {headerMeta.title}
          </Text>
        </View>
        <View style={styles.headerActions}>
          {mode === "popover" && onPinPanel ? (
            <Pressable
              accessibilityRole="button"
              style={styles.iconButton}
              onPress={() => {
                onPinPanel();
                onClose?.();
              }}
            >
              <Icon name="PanelRight" size={12} color={theme.colors.foreground} />
              <Text style={styles.iconButtonText}>Pin</Text>
            </Pressable>
          ) : null}
          {mode === "popover" && onClose ? (
            <Pressable accessibilityRole="button" style={styles.iconButton} onPress={onClose}>
              <Icon name="X" size={12} color={theme.colors.foreground} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {section ? null : (
        <View style={styles.tabs}>
          {tabItems.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                onPress={() => setSelectedTab(tab.id)}
                style={[styles.tab, active ? styles.tabActive : null]}
              >
                {tab.running ? (
                  <StatusRing color={runningColor} ringSize={10} frameSize={12} />
                ) : (
                  <Icon
                    name={tab.icon}
                    size={12}
                    color={active ? theme.colors.accent : theme.colors.foregroundMuted}
                  />
                )}
                <Text style={active ? styles.tabTextActive : styles.tabText}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {subState.status === "error" ? (
        <Text style={styles.empty}>Failed to connect: {subState.error.message}</Text>
      ) : null}

      {mode === "panel" ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
          {renderActiveTab()}
        </ScrollView>
      ) : (
        <View style={styles.list}>{renderActiveTab()}</View>
      )}
    </View>
  );
}
