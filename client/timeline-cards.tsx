import { type PluginTimelineItemProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle } from "react-native";
import { stopTaskRpc } from "../shared/contracts";
import { extractFileBasename } from "../shared/parsers";
import type {
  StepListData,
  SubagentCallData,
  WorkflowCallData,
  WorkflowItem,
} from "../shared/schemas";
import {
  computeWorkflowProgress,
  formatWorkflowElapsed,
  isLiveInProgressSnapshot,
  isLiveWorkflowCall,
  matchWorkflowForCall,
  resolveRunningColor,
  resolveWorkflowLayout,
  statusTint,
  summarizeStepList,
  withAlpha,
} from "./presentation";
import { useAgentSnapshot } from "./snapshot-store";
import { StatusRing, TaskListRow } from "./status-indicators";
import { useAgentSummary } from "./summary-store";
import {
  StageViewToggle,
  WorkflowMetaChip,
  WorkflowStageView,
  WorkflowStatusPill,
  type StageViewMode,
} from "./workflow-swimlanes";

const TABULAR_NUMS: TextStyle = { fontVariant: ["tabular-nums"] };
const MONO_FONT: string = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

export function AgyStepListCard({
  agentId,
  item,
  theme,
}: PluginTimelineItemProps<StepListData>) {
  const { steps } = item.data;
  const [isExpanded, setIsExpanded] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const liveSummary = useAgentSummary(agentId);
  const summary = useMemo(() => summarizeStepList(steps), [steps]);
  const isLiveRunning = isLiveInProgressSnapshot(steps, liveSummary);
  const runningColor = resolveRunningColor(theme);
  const isActive = isHovered || isExpanded;

  const handleToggle = useCallback(() => setIsExpanded((prev) => !prev), []);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);

  const styles = useMemo(
    () => ({
      container: {
        marginVertical: 2,
      },
      header: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "transparent",
        overflow: "hidden" as const,
      },
      headerExpanded: {
        backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
      },
      headerPressed: {
        opacity: 0.9,
      },
      disclosureButton: {
        flex: 1,
        minWidth: 0,
        paddingHorizontal: 8,
        paddingVertical: 4,
        flexDirection: "row" as const,
        alignItems: "center" as const,
      },
      iconBadge: {
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        marginRight: 4,
      },
      chevronExpanded: {
        transform: [{ rotate: "90deg" }],
      },
      labelRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        overflow: "hidden" as const,
      },
      label: {
        color: theme.colors.foregroundMuted,
        fontSize: 14,
        lineHeight: 20,
        flexShrink: 0,
      },
      labelActive: {
        color: theme.colors.foreground,
      },
      secondaryLabel: {
        flexShrink: 1,
        minWidth: 0,
        color: theme.colors.foregroundMuted,
        fontSize: 14,
        lineHeight: 20,
        marginLeft: 8,
      },
      secondaryLabelActive: {
        color: theme.colors.foreground,
      },
      detailWrapper: {
        borderBottomLeftRadius: 8,
        borderBottomRightRadius: 8,
        borderWidth: 1,
        borderTopWidth: 0,
        borderColor: theme.colors.border,
        padding: 8,
      },
      list: {
        gap: 4,
      },
      emptyText: {
        color: theme.colors.foregroundMuted,
        fontSize: 14,
        lineHeight: 20,
      },
    }),
    [theme],
  );

  const renderLeadingIcon = () => {
    if (isHovered || isExpanded) {
      return (
        <View style={isExpanded ? styles.chevronExpanded : undefined}>
          <Icon name="ChevronRight" size={14} color={theme.colors.foreground} />
        </View>
      );
    }
    if (isLiveRunning) {
      return (
        <StatusRing
          color={runningColor}
          ringSize={12}
          frameSize={16}
          accessibilityLabel={summary.secondaryLabel ?? summary.label}
        />
      );
    }
    if (summary.inProgressSteps.length > 0) {
      return <Icon name="CircleDot" size={14} color={runningColor} />;
    }
    if (summary.allDone) {
      return <Icon name="Check" size={14} color={theme.colors.foregroundMuted} />;
    }
    if (summary.hasFailed) {
      return <Icon name="XCircle" size={14} color={theme.colors.statusDanger} />;
    }
    return <Icon name="CheckSquare" size={14} color={theme.colors.foregroundMuted} />;
  };

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        onPress={handleToggle}
        onHoverIn={handleHoverIn}
        onHoverOut={handleHoverOut}
        style={({ pressed }) => [
          styles.header,
          isExpanded ? styles.headerExpanded : null,
          pressed ? styles.headerPressed : null,
        ]}
      >
        <View style={styles.disclosureButton}>
          <View style={styles.iconBadge}>{renderLeadingIcon()}</View>
          <View style={styles.labelRow}>
            <Text
              numberOfLines={1}
              style={[styles.label, isActive || isLiveRunning ? styles.labelActive : null]}
            >
              {summary.label}
            </Text>
            {summary.secondaryLabel ? (
              <Text
                numberOfLines={1}
                style={[styles.secondaryLabel, isActive ? styles.secondaryLabelActive : null]}
              >
                {summary.secondaryLabel}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>

      {isExpanded ? (
        <View style={styles.detailWrapper}>
          <View style={styles.list}>
            {steps.length === 0 ? (
              <Text style={styles.emptyText}>No tasks</Text>
            ) : (
              steps.map((step, index) => (
                <TaskListRow
                  key={`${index}:${step.title}`}
                  step={step}
                  theme={theme}
                  animateInProgress={isLiveRunning}
                />
              ))
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function AgySubagentCallCard({ item, theme }: PluginTimelineItemProps<SubagentCallData>) {
  const { role, typeName, model, prompt, status } = item.data;
  const [expanded, setExpanded] = useState(false);

  const runningColor = resolveRunningColor(theme);
  const isRunning = status === "running";
  const statusColor = isRunning
    ? runningColor
    : status === "failed"
      ? theme.colors.statusDanger
      : theme.colors.statusSuccess;

  const styles = useMemo(
    () => ({
      card: {
        gap: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 10,
        padding: 12,
        backgroundColor: theme.colors.surface1,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      headerLeft: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flex: 1,
      },
      role: {
        color: theme.colors.foreground,
        fontWeight: "600" as const,
        fontSize: 13,
      },
      badges: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      badge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        backgroundColor: theme.colors.surface2,
      },
      badgeText: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
      },
      runningBadgeText: {
        color: runningColor,
        fontSize: 11,
        fontWeight: "600" as const,
      },
      prompt: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        lineHeight: 17,
      },
      toggleText: {
        color: theme.colors.accent,
        fontSize: 11,
      },
    }),
    [theme, runningColor],
  );

  const showToggle = prompt.length > 140;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          {isRunning ? (
            <StatusRing
              color={runningColor}
              ringSize={12}
              frameSize={16}
              accessibilityLabel={`Running subagent: ${role}`}
            />
          ) : (
            <Icon name="Bot" size={14} color={statusColor} />
          )}
          <Text style={styles.role} numberOfLines={1}>
            {role}
          </Text>
        </View>
        <View style={styles.badges}>
          {isRunning ? (
            <View style={styles.badge}>
              <Text style={styles.runningBadgeText}>Running</Text>
            </View>
          ) : null}
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{typeName}</Text>
          </View>
          {model ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{model}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {prompt ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => showToggle && setExpanded((prev) => !prev)}
        >
          <Text style={styles.prompt} numberOfLines={expanded ? undefined : 2}>
            {prompt}
          </Text>
          {showToggle ? (
            <Text style={styles.toggleText}>{expanded ? "Show less" : "Show prompt"}</Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}

export function AgyWorkflowCallCard({
  agentId,
  item,
  theme,
  layout,
}: PluginTimelineItemProps<WorkflowCallData>) {
  const { description, script, scriptPath, status, taskId } = item.data;
  const compact = layout?.compact === true;
  const workflowLayout = resolveWorkflowLayout("timeline", compact);
  const c = theme.colors;
  const toast = useToast();
  const stopTask = useRpc(stopTaskRpc);

  const [viewModeOverride, setViewModeOverride] = useState<StageViewMode | null>(null);
  const viewMode: StageViewMode = viewModeOverride ?? workflowLayout.defaultViewMode;
  const [showScript, setShowScript] = useState(false);
  const [stopping, setStopping] = useState(false);

  const liveSummary = useAgentSummary(agentId);
  const snapshot = useAgentSnapshot(agentId);
  const matchedWorkflow = useMemo(
    () => (snapshot ? matchWorkflowForCall(snapshot.workflows, item.data) : undefined),
    [snapshot, item.data],
  );

  const liveSummaryMatch = isLiveWorkflowCall(description, liveSummary);
  const resolvedStatus: WorkflowItem["status"] = matchedWorkflow
    ? matchedWorkflow.status
    : status === "running" || liveSummaryMatch
      ? "running"
      : status === "failed"
        ? "failed"
        : status === "canceled"
          ? "cancelled"
          : "completed";

  const phases = matchedWorkflow?.phases ?? [];
  const currentPhase =
    matchedWorkflow?.currentPhase ??
    (liveSummaryMatch ? liveSummary?.activeWorkflowPhase ?? undefined : undefined);
  const resolvedTaskId = matchedWorkflow?.taskId ?? taskId;
  const isRunning = resolvedStatus === "running";
  const isFailed = resolvedStatus === "failed";
  const runningColor = resolveRunningColor(theme);
  const accentColor = isRunning
    ? runningColor
    : isFailed
      ? c.statusDanger
      : resolvedStatus === "completed"
        ? c.statusSuccess
        : c.statusWarning;

  const progress = useMemo(
    () =>
      matchedWorkflow
        ? computeWorkflowProgress(matchedWorkflow)
        : {
            completedStages: 0,
            totalStages: 0,
            progressPct: resolvedStatus === "completed" ? 100 : isRunning ? 15 : 0,
          },
    [matchedWorkflow, resolvedStatus, isRunning],
  );

  const elapsed = formatWorkflowElapsed(
    matchedWorkflow?.startedAt,
    matchedWorkflow?.finishedAt,
  );
  const sourceLabel = scriptPath ? extractFileBasename(scriptPath) || "Script" : "Python";
  const shortTaskId = resolvedTaskId ? resolvedTaskId.split("/").pop() : undefined;
  const subtitle = [
    currentPhase ?? "Antigravity Workflow",
    progress.totalStages > 0 ? `${progress.completedStages}/${progress.totalStages} stages` : "",
    elapsed,
  ]
    .filter(Boolean)
    .join(" · ");

  const handleStop = useCallback(async () => {
    if (!resolvedTaskId || stopping) return;
    setStopping(true);
    try {
      const res = await stopTask({ agentId, taskId: resolvedTaskId });
      toast.show(res.message, { variant: res.ok ? "info" : "warning" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to stop workflow");
    } finally {
      setStopping(false);
    }
  }, [agentId, resolvedTaskId, stopTask, stopping, toast]);

  const scriptPreview = script ?? scriptPath ?? "";

  return (
    <View
      style={{
        borderRadius: 10,
        backgroundColor: c.surface1,
        borderWidth: 1,
        borderColor: isFailed ? withAlpha(c.statusDanger, 0.45) : c.border,
        marginVertical: 4,
        overflow: "hidden",
        maxWidth: "100%",
      }}
    >
      <View
        style={{
          flexDirection: compact ? "column" : "row",
          alignItems: compact ? "stretch" : "center",
          justifyContent: "space-between",
          gap: 10,
          paddingHorizontal: 12,
          paddingTop: 11,
          paddingBottom: 10,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            flex: 1,
            minWidth: 0,
          }}
        >
          <View
            style={{
              width: 30,
              height: 30,
              borderRadius: 7,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: statusTint(accentColor, theme),
              borderWidth: 1,
              borderColor: withAlpha(accentColor, 0.28),
            }}
          >
            <Icon name={isFailed ? "Wrench" : "Workflow"} size={15} color={accentColor} />
          </View>

          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 6,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 13.5,
                  lineHeight: 18,
                  fontWeight: "600",
                  color: c.foreground,
                  flexShrink: 1,
                }}
              >
                {description}
              </Text>
              <WorkflowMetaChip theme={theme} label={shortTaskId ?? sourceLabel} />
            </View>

            <Text
              numberOfLines={1}
              style={[
                TABULAR_NUMS,
                {
                  fontSize: 11.5,
                  lineHeight: 16,
                  color: isFailed ? c.statusDanger : c.foregroundMuted,
                },
              ]}
            >
              {subtitle}
            </Text>
          </View>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          <WorkflowStatusPill theme={theme} status={resolvedStatus} />
          <StageViewToggle theme={theme} mode={viewMode} onChange={setViewModeOverride} />
          {scriptPreview ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showScript ? "Hide workflow script" : "Show workflow script"}
              accessibilityState={{ expanded: showScript }}
              onPress={() => setShowScript((prev) => !prev)}
              style={{
                height: 26,
                paddingHorizontal: 7,
                borderRadius: 6,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                backgroundColor: showScript ? c.surface2 : c.surface0,
                borderWidth: 1,
                borderColor: c.border,
              }}
            >
              <Icon
                name="Code2"
                size={12}
                color={showScript ? c.foreground : c.foregroundMuted}
              />
            </Pressable>
          ) : null}
          {isRunning && resolvedTaskId ? (
            <Pressable
              accessibilityRole="button"
              disabled={stopping}
              onPress={() => void handleStop()}
              style={{
                height: 26,
                paddingHorizontal: 8,
                borderRadius: 6,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                backgroundColor: statusTint(c.statusDanger, theme),
                borderWidth: 1,
                borderColor: withAlpha(c.statusDanger, 0.35),
                opacity: stopping ? 0.5 : 1,
              }}
            >
              <Icon name="Square" size={11} color={c.statusDanger} />
              <Text style={{ fontSize: 11, fontWeight: "600", color: c.statusDanger }}>
                {stopping ? "Stopping…" : "Stop"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View
        style={{
          height: 2,
          width: "100%",
          backgroundColor: c.border,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            height: 2,
            width: `${progress.progressPct}%`,
            backgroundColor: isFailed
              ? c.statusDanger
              : resolvedStatus === "completed"
                ? c.statusSuccess
                : runningColor,
          }}
        />
      </View>

      <View style={{ padding: 12, gap: 10, minWidth: 0 }}>
        <WorkflowStageView
          mode={viewMode}
          columnWidth={workflowLayout.columnWidth}
          theme={theme}
          phases={phases}
          workflowStatus={resolvedStatus}
          currentPhase={currentPhase}
          resetKey={matchedWorkflow?.id ?? description}
          compact={workflowLayout.narrow}
        />

        {showScript && scriptPreview ? (
          <View
            style={{
              borderRadius: 7,
              padding: 9,
              gap: 4,
              backgroundColor: c.surface0,
              borderWidth: 1,
              borderColor: c.border,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: c.foregroundMuted }}>
              {scriptPath ? `Script: ${scriptPath}` : "Workflow Script"}
            </Text>
            <Text
              selectable
              numberOfLines={24}
              style={{
                fontSize: 11,
                lineHeight: 16,
                color: c.foreground,
                fontFamily: MONO_FONT,
              }}
            >
              {scriptPreview}
            </Text>
          </View>
        ) : null}

        {matchedWorkflow?.error ? (
          <View
            style={{
              borderRadius: 8,
              padding: 10,
              gap: 6,
              backgroundColor: statusTint(c.statusDanger, theme),
              borderWidth: 1,
              borderColor: withAlpha(c.statusDanger, 0.38),
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="TriangleAlert" size={14} color={c.statusDanger} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: c.statusDanger }}>
                Workflow execution failed
              </Text>
            </View>
            <Text
              selectable
              numberOfLines={12}
              style={{
                fontSize: 11.5,
                lineHeight: 17,
                color: c.foreground,
                fontFamily: MONO_FONT,
              }}
            >
              {matchedWorkflow.error}
            </Text>
          </View>
        ) : null}

        {matchedWorkflow?.output ? (
          <View
            style={{
              borderRadius: 7,
              padding: 9,
              gap: 6,
              backgroundColor: c.surface0,
              borderWidth: 1,
              borderColor: c.border,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: "600", color: c.foregroundMuted }}>
                Output
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void copyText(matchedWorkflow.output!).then(
                    () => toast.show("Copied workflow output"),
                    () => toast.error("Failed to copy output"),
                  );
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 4,
                  backgroundColor: c.surface2,
                }}
              >
                <Icon name="Copy" size={11} color={c.foreground} />
                <Text style={{ fontSize: 10.5, color: c.foreground }}>Copy</Text>
              </Pressable>
            </View>
            <Text
              selectable
              numberOfLines={12}
              style={{
                fontSize: 11,
                lineHeight: 16,
                color: c.foreground,
                fontFamily: MONO_FONT,
              }}
            >
              {matchedWorkflow.output}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
