import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle } from "react-native";
import type { WorkflowItem } from "../shared/schemas";
import {
  computeWorkflowProgress,
  formatWorkflowElapsed,
  resolveRunningColor,
  resolveWorkflowLayout,
  statusTint,
  withAlpha,
} from "./presentation";
import {
  StageBreadcrumbBar,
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

export interface WorkflowCardProps {
  workflow: WorkflowItem;
  theme: PluginTheme;
  expanded: boolean;
  busy: boolean;
  compact?: boolean;
  defaultViewMode?: StageViewMode;
  columnWidth?: number;
  rawLog?: string;
  onToggle: () => void;
  onRefreshLog?: () => void;
  onStop?: () => void;
}

export function WorkflowCard({
  workflow,
  theme,
  expanded,
  busy,
  compact = false,
  defaultViewMode,
  columnWidth,
  rawLog,
  onToggle,
  onRefreshLog,
  onStop,
}: WorkflowCardProps) {
  const c = theme.colors;
  const toast = useToast();
  const fallbackLayout = resolveWorkflowLayout("panel", compact);
  const resolvedColumnWidth = columnWidth ?? fallbackLayout.columnWidth;
  const [viewModeOverride, setViewModeOverride] = useState<StageViewMode | null>(null);
  const viewMode: StageViewMode =
    viewModeOverride ?? defaultViewMode ?? fallbackLayout.defaultViewMode;
  const [showRawLog, setShowRawLog] = useState(false);

  const runningColor = resolveRunningColor(theme);
  const isRunning = workflow.status === "running";
  const isFailed = workflow.status === "failed";
  const accentColor = isRunning
    ? runningColor
    : isFailed
      ? c.statusDanger
      : workflow.status === "completed"
        ? c.statusSuccess
        : c.statusWarning;

  const progress = useMemo(() => computeWorkflowProgress(workflow), [workflow]);
  const elapsed = formatWorkflowElapsed(workflow.startedAt, workflow.finishedAt);
  const shortTaskId = workflow.taskId ? workflow.taskId.split("/").pop() : undefined;

  const subtitle = [
    workflow.currentPhase ?? "Workflow",
    progress.totalStages > 0 ? `${progress.completedStages}/${progress.totalStages} stages` : "",
    elapsed,
  ]
    .filter(Boolean)
    .join(" · ");

  const styles = useMemo(
    () => ({
      card: {
        width: "100%" as const,
        maxWidth: "100%" as const,
        minWidth: 0,
        borderRadius: 10,
        backgroundColor: c.surface1,
        borderWidth: 1,
        borderColor: isFailed ? withAlpha(c.statusDanger, 0.45) : c.border,
        overflow: "hidden" as const,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        paddingHorizontal: 11,
        paddingVertical: 10,
        minWidth: 0,
      },
      headerCompact: {
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 7,
        minWidth: 0,
      },
      headerCompactTop: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
        minWidth: 0,
      },
      headerLead: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 9,
        flex: 1,
        minWidth: compact ? 0 : 160,
      },
      iconBox: {
        width: 28,
        height: 28,
        borderRadius: 7,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        backgroundColor: statusTint(accentColor, theme),
        borderWidth: 1,
        borderColor: withAlpha(accentColor, 0.28),
      },
      titleBlock: {
        flex: 1,
        minWidth: 0,
        gap: 2,
      },
      titleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      title: {
        color: c.foreground,
        fontSize: 13,
        lineHeight: 17,
        fontWeight: "600" as const,
        flexShrink: 1,
      },
      subtitle: {
        color: isFailed ? c.statusDanger : c.foregroundMuted,
        fontSize: 11.5,
        lineHeight: 15,
      },
      headerControls: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      progressTrack: {
        height: 2,
        width: "100%" as const,
        backgroundColor: c.border,
        overflow: "hidden" as const,
      },
      progressFill: {
        height: 2,
        width: `${progress.progressPct}%` as `${number}%`,
        backgroundColor: isFailed
          ? c.statusDanger
          : workflow.status === "completed"
            ? c.statusSuccess
            : runningColor,
      },
      body: {
        padding: compact ? 10 : 11,
        gap: compact ? 8 : 10,
        minWidth: 0,
      },
      metaText: {
        color: c.foregroundMuted,
        fontSize: 11.5,
        lineHeight: 16,
      },
      errorBox: {
        borderRadius: 8,
        padding: 10,
        gap: 6,
        backgroundColor: statusTint(c.statusDanger, theme),
        borderWidth: 1,
        borderColor: withAlpha(c.statusDanger, 0.38),
        minWidth: 0,
      },
      errorHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      errorHeading: {
        color: c.statusDanger,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      errorText: {
        color: c.foreground,
        fontSize: 11,
        lineHeight: 16,
        fontFamily: MONO_FONT,
      },
      logBox: {
        padding: 8,
        borderRadius: 7,
        backgroundColor: c.surface0,
        borderWidth: 1,
        borderColor: c.border,
        minWidth: 0,
      },
      logText: {
        color: c.foreground,
        fontSize: 11,
        lineHeight: 16,
        fontFamily: MONO_FONT,
      },
      actionBar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      iconButton: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: c.surface2,
        borderWidth: 1,
        borderColor: c.border,
      },
      iconButtonText: {
        color: c.foreground,
        fontSize: 11,
        fontWeight: "500" as const,
      },
      dangerButton: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: statusTint(c.statusDanger, theme),
        borderWidth: 1,
        borderColor: withAlpha(c.statusDanger, 0.38),
      },
      dangerText: {
        color: c.statusDanger,
        fontSize: 11,
        fontWeight: "600" as const,
      },
      chevronButton: {
        width: 24,
        height: 24,
        borderRadius: 5,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        flexShrink: 0,
      },
    }),
    [c, theme, compact, isFailed, accentColor, progress.progressPct, workflow.status, runningColor],
  );

  const leadContent = (
    <>
      <View style={styles.iconBox}>
        <Icon name={isFailed ? "Wrench" : "Workflow"} size={14} color={accentColor} />
      </View>
      <View style={styles.titleBlock}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {workflow.description}
          </Text>
          <WorkflowMetaChip theme={theme} label={shortTaskId ?? "Sync"} />
        </View>
        <Text style={[TABULAR_NUMS, styles.subtitle]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </>
  );

  const statusAndActionControls = (
    <>
      <WorkflowStatusPill theme={theme} status={workflow.status} />
      {expanded ? (
        <StageViewToggle theme={theme} mode={viewMode} onChange={setViewModeOverride} />
      ) : null}
      {isRunning && workflow.taskId && onStop ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={styles.dangerButton}
          onPress={onStop}
        >
          <Icon name="Square" size={11} color={c.statusDanger} />
          <Text style={styles.dangerText}>{busy ? "Stopping…" : "Stop"}</Text>
        </Pressable>
      ) : null}
    </>
  );

  const chevronControl = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={expanded ? "Collapse workflow" : "Expand workflow"}
      onPress={onToggle}
      style={styles.chevronButton}
    >
      <Icon
        name={expanded ? "ChevronDown" : "ChevronRight"}
        size={14}
        color={c.foregroundMuted}
      />
    </Pressable>
  );

  return (
    <View style={styles.card}>
      {compact ? (
        <View style={styles.headerCompact}>
          <View style={styles.headerCompactTop}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={onToggle}
              style={styles.headerLead}
            >
              {leadContent}
            </Pressable>
            {chevronControl}
          </View>
          <View style={styles.headerControls}>{statusAndActionControls}</View>
        </View>
      ) : (
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={onToggle}
            style={styles.headerLead}
          >
            {leadContent}
          </Pressable>

          <View style={styles.headerControls}>
            {statusAndActionControls}
            {chevronControl}
          </View>
        </View>
      )}

      <View style={styles.progressTrack}>
        <View style={styles.progressFill} />
      </View>

      {expanded ? (
        <View style={styles.body}>
          {workflow.scriptPath ? (
            <Text style={styles.metaText} numberOfLines={1}>
              {workflow.scriptPath}
            </Text>
          ) : null}

          <StageBreadcrumbBar
            theme={theme}
            phases={workflow.phases}
            workflowStatus={workflow.status}
            currentPhase={workflow.currentPhase}
          />

          <WorkflowStageView
            mode={viewMode}
            columnWidth={resolvedColumnWidth}
            theme={theme}
            phases={workflow.phases}
            workflowStatus={workflow.status}
            currentPhase={workflow.currentPhase}
            resetKey={workflow.id}
            compact={compact}
          />

          {workflow.error ? (
            <View style={styles.errorBox}>
              <View style={styles.errorHeader}>
                <Icon name="TriangleAlert" size={13} color={c.statusDanger} />
                <Text style={styles.errorHeading}>Workflow execution failed</Text>
              </View>
              <Text selectable style={styles.errorText} numberOfLines={12}>
                {workflow.error}
              </Text>
            </View>
          ) : null}

          {workflow.output ? (
            <View style={styles.logBox}>
              <Text selectable style={styles.logText} numberOfLines={14}>
                {workflow.output}
              </Text>
            </View>
          ) : null}

          {showRawLog ? (
            rawLog === undefined ? (
              <Text style={styles.metaText}>Loading log…</Text>
            ) : rawLog ? (
              <View style={styles.logBox}>
                <Text selectable style={styles.logText} numberOfLines={18}>
                  {rawLog}
                </Text>
              </View>
            ) : (
              <Text style={styles.metaText}>No raw log output available.</Text>
            )
          ) : null}

          <View style={styles.actionBar}>
            {workflow.taskId && workflow.logPath && onRefreshLog ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  style={styles.iconButton}
                  onPress={() => {
                    if (!showRawLog) setShowRawLog(true);
                    onRefreshLog();
                  }}
                >
                  <Icon
                    name={showRawLog ? "RefreshCw" : "FileText"}
                    size={12}
                    color={c.foreground}
                  />
                  <Text style={styles.iconButtonText}>
                    {showRawLog ? "Refresh log" : "Raw log"}
                  </Text>
                </Pressable>
                {showRawLog ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.iconButton}
                    onPress={() => setShowRawLog(false)}
                  >
                    <Icon name="ChevronUp" size={12} color={c.foreground} />
                    <Text style={styles.iconButtonText}>Hide log</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
            {showRawLog && rawLog ? (
              <Pressable
                accessibilityRole="button"
                style={styles.iconButton}
                onPress={() => {
                  void copyText(rawLog).then(
                    () => toast.show("Copied workflow log"),
                    () => toast.error("Failed to copy log"),
                  );
                }}
              >
                <Icon name="Copy" size={12} color={c.foreground} />
                <Text style={styles.iconButtonText}>Copy log</Text>
              </Pressable>
            ) : null}
            {workflow.output ? (
              <Pressable
                accessibilityRole="button"
                style={styles.iconButton}
                onPress={() => {
                  void copyText(workflow.output!).then(
                    () => toast.show("Copied workflow output"),
                    () => toast.error("Failed to copy output"),
                  );
                }}
              >
                <Icon name="Copy" size={12} color={c.foreground} />
                <Text style={styles.iconButtonText}>Copy output</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}
