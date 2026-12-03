import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import type { WorkflowAgentItem, WorkflowItem, WorkflowPhaseItem } from "../shared/schemas";
import {
  type WorkflowPhaseStatus,
  resolveRunningColor,
  resolveWorkflowPhaseStatus,
  statusTint,
  withAlpha,
} from "./presentation";
import { StatusRing } from "./status-indicators";

export type StageViewMode = "lanes" | "list";

const TABULAR_NUMS: TextStyle = { fontVariant: ["tabular-nums"] };
const MONO_FONT: string = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});
const MAX_COLLAPSED_PHASE_LOGS = 4;

type DisplayStatus = WorkflowItem["status"] | WorkflowPhaseStatus;

function statusToneColor(
  status: DisplayStatus,
  theme: PluginTheme,
  runningColor: string,
): string {
  switch (status) {
    case "running":
      return runningColor;
    case "completed":
      return theme.colors.statusSuccess;
    case "failed":
      return theme.colors.statusDanger;
    case "cancelled":
      return theme.colors.statusWarning;
    case "pending":
    default:
      return theme.colors.foregroundMuted;
  }
}

function statusIconName(status: DisplayStatus): string {
  switch (status) {
    case "running":
      return "LoaderCircle";
    case "completed":
      return "CheckCircle2";
    case "failed":
      return "XCircle";
    case "cancelled":
      return "Ban";
    case "pending":
    default:
      return "Clock";
  }
}

function statusTextLabel(status: DisplayStatus): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Stopped";
    case "pending":
    default:
      return "Pending";
  }
}

function agentStatusVisual(
  status: WorkflowAgentItem["status"],
  theme: PluginTheme,
  runningColor: string,
): { color: string; icon: string; label: string } {
  switch (status) {
    case "running":
      return { color: runningColor, icon: "LoaderCircle", label: "Running" };
    case "done":
      return { color: theme.colors.statusSuccess, icon: "CheckCircle2", label: "Done" };
    case "failed":
      return { color: theme.colors.statusDanger, icon: "XCircle", label: "Failed" };
    case "cancelled":
      return { color: theme.colors.statusWarning, icon: "Ban", label: "Stopped" };
  }
}

function chunkRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

function formatLaneSummary(phase: WorkflowPhaseItem, pStatus: WorkflowPhaseStatus): string {
  const parts: string[] = [];
  if (phase.agents.length > 0) {
    const active = phase.agents.filter((a) => a.status === "running").length;
    parts.push(
      `${phase.agents.length} worker${phase.agents.length === 1 ? "" : "s"}${
        active > 0 ? ` · ${active} active` : ""
      }`,
    );
  }
  if (phase.logs.length > 0) {
    parts.push(`${phase.logs.length} log${phase.logs.length === 1 ? "" : "s"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : statusTextLabel(pStatus);
}

export function WorkflowStatusPill({
  theme,
  status,
  label,
}: {
  theme: PluginTheme;
  status: DisplayStatus;
  label?: string;
}) {
  const runningColor = resolveRunningColor(theme);
  const fg = statusToneColor(status, theme, runningColor);

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: statusTint(fg, theme),
        borderWidth: 1,
        borderColor: withAlpha(fg, 0.28),
        flexShrink: 0,
      }}
    >
      {status === "running" ? (
        <StatusRing color={fg} ringSize={10} frameSize={12} accessibilityLabel="Running" />
      ) : (
        <Icon name={statusIconName(status)} size={11} color={fg} />
      )}
      <Text
        numberOfLines={1}
        style={[
          TABULAR_NUMS,
          {
            fontSize: 11,
            lineHeight: 14,
            fontWeight: "600",
            color: fg,
          },
        ]}
      >
        {label ?? statusTextLabel(status)}
      </Text>
    </View>
  );
}

export function WorkflowMetaChip({
  theme,
  label,
  icon,
  mono = true,
  tone,
}: {
  theme: PluginTheme;
  label: string;
  icon?: string;
  mono?: boolean;
  tone?: string;
}) {
  const c = theme.colors;
  const fg = tone ?? c.foregroundMuted;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        backgroundColor: tone ? statusTint(tone, theme) : c.surface2,
        borderWidth: 1,
        borderColor: tone ? withAlpha(tone, 0.26) : c.border,
        maxWidth: "100%",
        minWidth: 0,
      }}
    >
      {icon ? <Icon name={icon} size={10} color={fg} /> : null}
      <Text
        numberOfLines={1}
        style={[
          TABULAR_NUMS,
          {
            fontSize: 11,
            lineHeight: 14,
            fontWeight: "500",
            color: fg,
            fontFamily: mono ? MONO_FONT : undefined,
            flexShrink: 1,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function StageViewToggle({
  theme,
  mode,
  onChange,
}: {
  theme: PluginTheme;
  mode: StageViewMode;
  onChange: (mode: StageViewMode) => void;
}) {
  const c = theme.colors;
  const options: ReadonlyArray<{ id: StageViewMode; icon: string; label: string }> = [
    { id: "lanes", icon: "Columns3", label: "Horizontal swimlanes" },
    { id: "list", icon: "ListTree", label: "Vertical stage list" },
  ];

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        padding: 2,
        borderRadius: 6,
        backgroundColor: c.surface0,
        borderWidth: 1,
        borderColor: c.border,
        gap: 2,
      }}
    >
      {options.map((opt) => {
        const active = mode === opt.id;
        return (
          <Pressable
            key={opt.id}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.id)}
            style={{
              width: 24,
              height: 22,
              borderRadius: 4,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: active ? c.surface2 : "transparent",
            }}
          >
            <Icon
              name={opt.icon}
              size={12}
              color={active ? c.foreground : c.foregroundMuted}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

export function StageBreadcrumbBar({
  theme,
  phases,
  workflowStatus,
  currentPhase,
}: {
  theme: PluginTheme;
  phases: readonly WorkflowPhaseItem[];
  workflowStatus: WorkflowItem["status"];
  currentPhase?: string;
}) {
  if (phases.length < 2) return null;
  const c = theme.colors;
  const runningColor = resolveRunningColor(theme);

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
      {phases.map((phase, idx) => {
        const pStatus = resolveWorkflowPhaseStatus(
          phase,
          idx,
          phases.length,
          workflowStatus,
          currentPhase,
        );
        const fg = statusToneColor(pStatus, theme, runningColor);
        const title = phase.name || `Stage ${idx + 1}`;
        return (
          <View
            key={`${idx}:${title}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
          >
            {idx > 0 ? <Icon name="ArrowRight" size={10} color={c.foregroundMuted} /> : null}
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 5,
                backgroundColor:
                  pStatus === "running"
                    ? statusTint(runningColor, theme)
                    : pStatus === "failed"
                      ? statusTint(c.statusDanger, theme)
                      : c.surface0,
                borderWidth: 1,
                borderColor:
                  pStatus === "running"
                    ? withAlpha(runningColor, 0.45)
                    : pStatus === "failed"
                      ? withAlpha(c.statusDanger, 0.35)
                      : c.border,
              }}
            >
              <Text
                numberOfLines={1}
                style={[
                  TABULAR_NUMS,
                  {
                    fontSize: 10.5,
                    fontWeight: "600",
                    color: fg,
                    maxWidth: 112,
                  },
                ]}
              >
                {idx + 1}. {title}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function PhaseLogsBox({ theme, logs }: { theme: PluginTheme; logs: readonly string[] }) {
  const [expanded, setExpanded] = useState(false);
  if (logs.length === 0) return null;
  const c = theme.colors;
  const hasOverflow = logs.length > MAX_COLLAPSED_PHASE_LOGS;
  const visibleLogs = expanded ? logs : logs.slice(-MAX_COLLAPSED_PHASE_LOGS);

  return (
    <View
      style={{
        borderRadius: 7,
        paddingHorizontal: 8,
        paddingVertical: 6,
        gap: 3,
        backgroundColor: c.surface0,
        borderWidth: 1,
        borderColor: withAlpha(c.border, 0.8),
      }}
    >
      {visibleLogs.map((entry, index) => (
        <Text
          key={`${index}:${entry.slice(0, 24)}`}
          numberOfLines={expanded ? 4 : 2}
          style={{
            fontSize: 11,
            lineHeight: 15,
            color: c.foregroundMuted,
            fontFamily: MONO_FONT,
          }}
        >
          · {entry}
        </Text>
      ))}
      {hasOverflow ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded((prev) => !prev)}
          style={{ paddingTop: 2 }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: "600", color: c.accent }}>
            {expanded
              ? "Show fewer logs"
              : `Show all ${logs.length} logs (+${logs.length - MAX_COLLAPSED_PHASE_LOGS})`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function WorkflowWorkerTile({
  theme,
  agent,
  fillRow,
  expanded,
  onToggle,
}: {
  theme: PluginTheme;
  agent: WorkflowAgentItem;
  fillRow: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const c = theme.colors;
  const toast = useToast();
  const runningColor = resolveRunningColor(theme);
  const visual = agentStatusVisual(agent.status, theme, runningColor);
  const isRunning = agent.status === "running";
  const isFailed = agent.status === "failed";
  const hasDetails = agent.recentSteps.length > 0 || Boolean(agent.conversationId);
  const snippet = isRunning ? agent.lastActivity : agent.resultPreview ?? agent.lastActivity;

  const containerStyle: ViewStyle = {
    ...(fillRow ? { flex: 1, minWidth: 0 } : { width: "100%", minWidth: 0 }),
    maxWidth: "100%",
    backgroundColor: expanded ? c.surface1 : c.surface0,
    borderRadius: 8,
    padding: 9,
    gap: 6,
    borderWidth: 1,
    borderColor: expanded
      ? c.accent
      : isRunning
        ? withAlpha(runningColor, 0.45)
        : isFailed
          ? withAlpha(c.statusDanger, 0.45)
          : c.border,
  };

  const headerContent = (
    <>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            flex: 1,
            minWidth: 0,
          }}
        >
          {isRunning ? (
            <StatusRing
              color={runningColor}
              ringSize={10}
              frameSize={14}
              accessibilityLabel={`Running worker: ${agent.role}`}
            />
          ) : (
            <Icon name={visual.icon} size={13} color={visual.color} />
          )}
          <Text
            numberOfLines={1}
            style={{
              fontSize: 12,
              lineHeight: 16,
              fontWeight: "600",
              color: c.foreground,
              fontFamily: MONO_FONT,
              flexShrink: 1,
            }}
          >
            {agent.role}
          </Text>
        </View>

        <View
          style={{
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 5,
            backgroundColor: statusTint(visual.color, theme),
            flexShrink: 0,
          }}
        >
          <Text
            numberOfLines={1}
            style={[
              TABULAR_NUMS,
              {
                fontSize: 10,
                lineHeight: 13,
                fontWeight: "600",
                color: visual.color,
              },
            ]}
          >
            {visual.label}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
        <WorkflowMetaChip theme={theme} icon="Bot" label={agent.typeName} />
        {agent.stepCount > 0 ? (
          <WorkflowMetaChip
            theme={theme}
            label={`${agent.stepCount} step${agent.stepCount === 1 ? "" : "s"}`}
          />
        ) : null}
      </View>

      {snippet ? (
        <View
          style={{
            backgroundColor: c.surface1,
            borderRadius: 6,
            paddingHorizontal: 7,
            paddingVertical: 5,
            borderWidth: 1,
            borderColor: withAlpha(c.border, 0.7),
            minWidth: 0,
          }}
        >
          <Text
            numberOfLines={expanded ? 8 : 2}
            style={{
              fontSize: 11,
              lineHeight: 15,
              color: isFailed ? c.statusDanger : c.foregroundMuted,
              fontFamily: MONO_FONT,
            }}
          >
            {snippet}
          </Text>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={containerStyle}>
      {hasDetails ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`Inspect worker ${agent.role}`}
          onPress={onToggle}
          style={{ gap: 6 }}
        >
          {headerContent}
        </Pressable>
      ) : (
        <View style={{ gap: 6 }}>{headerContent}</View>
      )}

      {expanded && hasDetails ? (
        <View
          style={{
            gap: 4,
            paddingTop: 6,
            borderTopWidth: 1,
            borderTopColor: c.border,
          }}
        >
          {agent.recentSteps.map((step) => (
            <Text
              key={`${step.stepIndex}:${step.summary}`}
              numberOfLines={2}
              style={{
                fontSize: 10.5,
                lineHeight: 15,
                color: c.foreground,
                fontFamily: MONO_FONT,
              }}
            >
              #{step.stepIndex} [{step.kind}] {step.summary}
            </Text>
          ))}
          {agent.conversationId ? (
            <View style={{ flexDirection: "row", alignItems: "center", paddingTop: 2 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void copyText(agent.conversationId!).then(
                    () => toast.show("Copied worker ID"),
                    () => toast.error("Failed to copy ID"),
                  );
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 5,
                  backgroundColor: c.surface2,
                }}
              >
                <Icon name="Copy" size={11} color={c.foreground} />
                <Text style={{ fontSize: 10.5, color: c.foreground }}>Copy ID</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function EmptyStagesNotice({
  theme,
  workflowStatus,
}: {
  theme: PluginTheme;
  workflowStatus: WorkflowItem["status"];
}) {
  const c = theme.colors;
  return (
    <View
      style={{
        paddingVertical: 12,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: c.surface0,
        borderWidth: 1,
        borderColor: c.border,
      }}
    >
      <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
        {workflowStatus === "running"
          ? "Waiting for the first stage to start…"
          : "No stages recorded."}
      </Text>
    </View>
  );
}

export interface WorkflowStageViewProps {
  mode: StageViewMode;
  theme: PluginTheme;
  phases: readonly WorkflowPhaseItem[];
  workflowStatus: WorkflowItem["status"];
  currentPhase?: string;
  resetKey?: string;
  columnWidth?: number;
  compact?: boolean;
}

export function WorkflowStageSwimlanes({
  theme,
  phases,
  workflowStatus,
  currentPhase,
  resetKey,
  columnWidth = 248,
}: Omit<WorkflowStageViewProps, "mode" | "compact">) {
  const c = theme.colors;
  const runningColor = resolveRunningColor(theme);
  const [expandedWorkers, setExpandedWorkers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setExpandedWorkers({});
  }, [resetKey]);

  if (phases.length === 0) {
    return <EmptyStagesNotice theme={theme} workflowStatus={workflowStatus} />;
  }

  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator
      style={{ width: "100%", maxWidth: "100%", flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{
        flexDirection: "row",
        alignItems: "flex-start",
        paddingBottom: 6,
      }}
    >
      {phases.map((phase, idx) => {
        const pStatus = resolveWorkflowPhaseStatus(
          phase,
          idx,
          phases.length,
          workflowStatus,
          currentPhase,
        );
        const fg = statusToneColor(pStatus, theme, runningColor);
        const isLast = idx === phases.length - 1;
        const laneTitle = phase.name || (phases.length === 1 ? "Execution" : `Stage ${idx + 1}`);

        const nextPhase = !isLast ? phases[idx + 1] : null;
        const nextStatus = nextPhase
          ? resolveWorkflowPhaseStatus(
              nextPhase,
              idx + 1,
              phases.length,
              workflowStatus,
              currentPhase,
            )
          : null;
        const connectorColor =
          nextStatus === "running"
            ? runningColor
            : nextStatus === "failed"
              ? c.statusDanger
              : nextStatus === "completed"
                ? c.statusSuccess
                : c.border;

        return (
          <View
            key={`${idx}:${laneTitle}`}
            style={{ flexDirection: "row", alignItems: "flex-start", flexShrink: 0 }}
          >
            <View
              style={{
                width: columnWidth,
                flexShrink: 0,
                borderRadius: 9,
                backgroundColor: c.surface1,
                borderWidth: 1,
                borderColor:
                  pStatus === "running"
                    ? withAlpha(runningColor, 0.42)
                    : pStatus === "failed"
                      ? withAlpha(c.statusDanger, 0.45)
                      : c.border,
                overflow: "hidden",
              }}
            >
              {pStatus === "running" || pStatus === "failed" ? (
                <View
                  style={{
                    height: 2,
                    width: "100%",
                    backgroundColor: pStatus === "failed" ? c.statusDanger : runningColor,
                  }}
                />
              ) : null}

              <View
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: c.border,
                  backgroundColor: c.surface0,
                  gap: 4,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {pStatus === "running" ? (
                      <StatusRing color={runningColor} ringSize={10} frameSize={14} />
                    ) : (
                      <Icon name={statusIconName(pStatus)} size={13} color={fg} />
                    )}
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        lineHeight: 16,
                        fontWeight: "600",
                        color: pStatus === "failed" ? c.statusDanger : c.foreground,
                        flexShrink: 1,
                      }}
                    >
                      {laneTitle}
                    </Text>
                  </View>

                  <Text
                    style={[
                      TABULAR_NUMS,
                      { fontSize: 10.5, fontWeight: "600", color: fg, flexShrink: 0 },
                    ]}
                  >
                    #{idx + 1}
                  </Text>
                </View>

                <Text
                  numberOfLines={1}
                  style={[TABULAR_NUMS, { fontSize: 10.5, color: c.foregroundMuted }]}
                >
                  {formatLaneSummary(phase, pStatus)}
                </Text>
              </View>

              <View style={{ padding: 8, gap: 7 }}>
                {phase.agents.map((agent, aIdx) => {
                  const key = agent.conversationId ?? `${idx}:${aIdx}:${agent.role}`;
                  return (
                    <WorkflowWorkerTile
                      key={key}
                      theme={theme}
                      agent={agent}
                      fillRow={false}
                      expanded={Boolean(expandedWorkers[key])}
                      onToggle={() =>
                        setExpandedWorkers((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                    />
                  );
                })}

                <PhaseLogsBox theme={theme} logs={phase.logs} />

                {phase.agents.length === 0 && phase.logs.length === 0 ? (
                  <View
                    style={{
                      paddingVertical: 10,
                      paddingHorizontal: 8,
                      borderRadius: 6,
                      backgroundColor: c.surface0,
                      borderWidth: 1,
                      borderColor: c.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: c.foregroundMuted }}>
                      {pStatus === "running"
                        ? "Stage executing…"
                        : pStatus === "failed"
                          ? "Stage failed"
                          : "Completed"}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {!isLast ? (
              <View
                style={{
                  width: 24,
                  flexShrink: 0,
                  paddingTop: 22,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                }}
              >
                <View
                  style={{
                    width: 6,
                    height: 1,
                    backgroundColor: withAlpha(connectorColor, 0.65),
                  }}
                />
                <Icon name="ChevronRight" size={13} color={connectorColor} />
              </View>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

export function WorkflowStagePipeline({
  theme,
  phases,
  workflowStatus,
  currentPhase,
  resetKey,
  compact = false,
}: Omit<WorkflowStageViewProps, "mode" | "columnWidth">) {
  const c = theme.colors;
  const runningColor = resolveRunningColor(theme);
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  const [expandedWorkers, setExpandedWorkers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setToggled({});
    setExpandedWorkers({});
  }, [resetKey]);

  if (phases.length === 0) {
    return <EmptyStagesNotice theme={theme} workflowStatus={workflowStatus} />;
  }

  return (
    <View style={{ gap: 6 }}>
      {phases.map((phase, idx) => {
        const pStatus = resolveWorkflowPhaseStatus(
          phase,
          idx,
          phases.length,
          workflowStatus,
          currentPhase,
        );
        const fg = statusToneColor(pStatus, theme, runningColor);
        const isLast = idx === phases.length - 1;
        const hasBody = phase.agents.length > 0 || phase.logs.length > 0;
        const defaultOpen =
          pStatus === "running" || pStatus === "failed" || phases.length === 1;
        const expanded = toggled[idx] !== undefined ? toggled[idx] : defaultOpen;
        const stageTitle = phase.name || (phases.length === 1 ? "Execution" : `Stage ${idx + 1}`);

        return (
          <View
            key={`${idx}:${stageTitle}`}
            style={{ flexDirection: "row", gap: 10, width: "100%", minWidth: 0 }}
          >
            <View style={{ width: 16, alignItems: "center", paddingTop: 10 }}>
              {pStatus === "running" ? (
                <StatusRing color={runningColor} ringSize={11} frameSize={14} />
              ) : (
                <Icon name={statusIconName(pStatus)} size={14} color={fg} />
              )}
              {!isLast ? (
                <View
                  style={{
                    width: 1,
                    flex: 1,
                    marginTop: 5,
                    backgroundColor: c.border,
                    minHeight: 10,
                  }}
                />
              ) : null}
            </View>

            <View
              style={{
                flex: 1,
                minWidth: 0,
                borderRadius: 8,
                backgroundColor:
                  pStatus === "running" || pStatus === "failed" ? c.surface1 : c.surface0,
                borderWidth: 1,
                borderColor:
                  pStatus === "running"
                    ? withAlpha(runningColor, 0.35)
                    : pStatus === "failed"
                      ? withAlpha(c.statusDanger, 0.4)
                      : c.border,
                overflow: "hidden",
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                disabled={!hasBody}
                onPress={() => hasBody && setToggled((prev) => ({ ...prev, [idx]: !expanded }))}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  backgroundColor: pressed && hasBody ? c.surface2 : "transparent",
                })}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 6,
                    flex: 1,
                    minWidth: 0,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12.5,
                      lineHeight: 17,
                      fontWeight: "600",
                      color: pStatus === "failed" ? c.statusDanger : c.foreground,
                      flexShrink: 1,
                      maxWidth: "100%",
                    }}
                  >
                    Stage {idx + 1}: {stageTitle}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      TABULAR_NUMS,
                      {
                        fontSize: 11.5,
                        lineHeight: 16,
                        color: c.foregroundMuted,
                        flexShrink: 1,
                        maxWidth: "100%",
                      },
                    ]}
                  >
                    · {formatLaneSummary(phase, pStatus)}
                  </Text>
                </View>

                {hasBody ? (
                  <Icon
                    name={expanded ? "ChevronDown" : "ChevronRight"}
                    size={13}
                    color={c.foregroundMuted}
                  />
                ) : null}
              </Pressable>

              {expanded && hasBody ? (
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: c.border,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  {phase.agents.length > 0 ? (
                    <View style={{ gap: 8 }}>
                      {chunkRows(
                        phase.agents,
                        compact || phase.agents.length === 1 ? 1 : 2,
                      ).map((row, rowIdx) => (
                        <View key={rowIdx} style={{ flexDirection: "row", gap: 8, minWidth: 0 }}>
                          {row.map((agent, aIdx) => {
                            const key =
                              agent.conversationId ?? `${idx}:${rowIdx}:${aIdx}:${agent.role}`;
                            return (
                              <WorkflowWorkerTile
                                key={key}
                                theme={theme}
                                agent={agent}
                                fillRow
                                expanded={Boolean(expandedWorkers[key])}
                                onToggle={() =>
                                  setExpandedWorkers((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                              />
                            );
                          })}
                          {!compact && phase.agents.length > 1 && row.length === 1 ? (
                            <View style={{ flex: 1 }} />
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <PhaseLogsBox theme={theme} logs={phase.logs} />
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function WorkflowStageView({ mode, columnWidth, ...props }: WorkflowStageViewProps) {
  if (mode === "lanes") {
    return <WorkflowStageSwimlanes {...props} columnWidth={columnWidth} />;
  }
  return <WorkflowStagePipeline {...props} />;
}
