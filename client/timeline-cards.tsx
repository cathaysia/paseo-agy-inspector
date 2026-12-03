import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { StepListData, SubagentCallData } from "../shared/schemas";
import { isLiveInProgressSnapshot, resolveRunningColor, summarizeStepList } from "./presentation";
import { StatusRing, TaskListRow } from "./status-indicators";
import { useAgentSummary } from "./summary-store";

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
