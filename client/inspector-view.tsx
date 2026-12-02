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
import { stepStatusColor, stepStatusIcon } from "./timeline-cards";

export type InspectorTab = "tasks" | "subagents" | "background";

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
  if (snapshot.subagents.some((s) => s.status === "running")) return "subagents";
  if (snapshot.backgroundTasks.some((t) => t.status === "running")) return "background";
  if (snapshot.steps.length > 0) return "tasks";
  if (snapshot.subagents.length > 0) return "subagents";
  if (snapshot.backgroundTasks.length > 0) return "background";
  return "tasks";
}

function statusBadgeColors(
  status: string,
  theme: PluginTheme,
): { bg: string; fg: string; label: string } {
  switch (status) {
    case "running":
      return { bg: theme.colors.surface2, fg: theme.colors.accent, label: "Running" };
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
  const [snapshot, setSnapshot] = useState<AgentInspectorSnapshot | null>(null);
  const [selectedTab, setSelectedTab] = useState<InspectorTab | null>(null);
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
    setSnapshot(event);
  });

  const activeTab = section ?? selectedTab ?? defaultTab(snapshot);
  const steps = snapshot?.steps ?? [];
  const subagents = useMemo(
    () => sortRunningFirst(snapshot?.subagents ?? []),
    [snapshot?.subagents],
  );
  const tasks = useMemo(
    () => sortRunningFirst(snapshot?.backgroundTasks ?? []),
    [snapshot?.backgroundTasks],
  );

  const stepsDone = countCompletedSteps(steps);
  const runningSubagents = subagents.filter((s) => s.status === "running").length;
  const runningTasks = tasks.filter((t) => t.status === "running").length;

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
        width: mode === "popover" ? (compact ? ("100%" as const) : 388) : undefined,
        backgroundColor: mode === "panel" ? theme.colors.surface0 : undefined,
        padding: mode === "panel" ? 14 : 0,
        gap: 10,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      headerTitleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      title: {
        color: theme.colors.foreground,
        fontSize: 14,
        fontWeight: "600" as const,
      },
      headerActions: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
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
      },
      empty: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        paddingVertical: 14,
        textAlign: "center" as const,
      },
      card: {
        gap: 6,
        padding: 10,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      cardRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      cardTitleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flex: 1,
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
      },
      pillText: {
        fontSize: 11,
        fontWeight: "600" as const,
      },
      progressTrack: {
        height: 4,
        borderRadius: 2,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden" as const,
      },
      progressFill: {
        height: 4,
        borderRadius: 2,
        backgroundColor:
          stepsDone === steps.length && steps.length > 0
            ? theme.colors.statusSuccess
            : theme.colors.accent,
      },
      stepRow: {
        flexDirection: "row" as const,
        alignItems: "flex-start" as const,
        gap: 8,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 7,
      },
      stepRowActive: {
        backgroundColor: theme.colors.surface2,
      },
      stepText: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 19,
        flex: 1,
      },
      stepTextDone: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        lineHeight: 19,
        flex: 1,
      },
      stepTextSkipped: {
        color: theme.colors.foregroundMuted,
        textDecorationLine: "line-through" as const,
        fontSize: 13,
        lineHeight: 19,
        flex: 1,
      },
      logBox: {
        padding: 8,
        borderRadius: 6,
        backgroundColor: theme.colors.surface0,
        borderWidth: 1,
        borderColor: theme.colors.border,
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
    [mode, compact, theme, stepsDone, steps.length],
  );

  const tabItems: { id: InspectorTab; label: string; icon: string }[] = [
    {
      id: "tasks",
      label: steps.length > 0 ? `Tasks ${stepsDone}/${steps.length}` : "Tasks",
      icon: "ListChecks",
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
    },
  ];

  const renderTasks = () => {
    if (steps.length === 0) {
      return <Text style={styles.empty}>No checklist steps recorded for this session yet.</Text>;
    }
    const ratio = Math.round((stepsDone / steps.length) * 100);
    return (
      <View style={styles.list}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${ratio}%` }]} />
        </View>
        {steps.map((step, index) => {
          const textStyle =
            step.status === "skipped"
              ? styles.stepTextSkipped
              : step.status === "done"
                ? styles.stepTextDone
                : styles.stepText;
          return (
            <View
              key={`${index}:${step.title}`}
              style={[styles.stepRow, step.status === "in_progress" ? styles.stepRowActive : null]}
            >
              <View style={{ paddingTop: 2 }}>
                <Icon
                  name={stepStatusIcon(step.status)}
                  size={14}
                  color={stepStatusColor(step.status, theme)}
                />
              </View>
              <Text style={textStyle}>{step.title}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  const renderSubagentCard = (sub: SubagentItem) => {
    const expanded = Boolean(expandedSubagents[sub.conversationId]);
    const badge = statusBadgeColors(sub.status, theme);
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
            <Icon name="Bot" size={14} color={badge.fg} />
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
    const badge = statusBadgeColors(task.status, theme);
    const logContent = fullLogs[task.taskId] ?? task.logTail ?? "";
    return (
      <View key={task.taskId} style={styles.card}>
        <Pressable
          accessibilityRole="button"
          onPress={() => handleToggleTask(task)}
          style={styles.cardRow}
        >
          <View style={styles.cardTitleRow}>
            <Icon
              name={task.kind === "timer" || task.kind === "cron" ? "Clock" : "Terminal"}
              size={14}
              color={badge.fg}
            />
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
      return <Text style={styles.empty}>Loading…</Text>;
    }
    if (activeTab === "tasks") return renderTasks();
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
          <Icon name={headerMeta.icon} size={15} color={theme.colors.accent} />
          <Text style={styles.title}>{headerMeta.title}</Text>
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
                <Icon
                  name={tab.icon}
                  size={12}
                  color={active ? theme.colors.accent : theme.colors.foregroundMuted}
                />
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
