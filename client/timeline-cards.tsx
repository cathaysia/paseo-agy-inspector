import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { countCompletedSteps } from "../shared/parsers";
import type { StepListData, StepStatus, SubagentCallData } from "../shared/schemas";

export function stepStatusIcon(status: StepStatus): string {
  switch (status) {
    case "done":
      return "CheckCircle2";
    case "in_progress":
      return "LoaderCircle";
    case "failed":
      return "XCircle";
    case "skipped":
      return "MinusCircle";
    default:
      return "Circle";
  }
}

export function stepStatusColor(status: StepStatus, theme: PluginTheme): string {
  switch (status) {
    case "done":
      return theme.colors.statusSuccess;
    case "in_progress":
      return theme.colors.accent;
    case "failed":
      return theme.colors.statusDanger;
    default:
      return theme.colors.foregroundMuted;
  }
}

export function AgyStepListCard({ item, theme }: PluginTimelineItemProps<StepListData>) {
  const { steps } = item.data;
  const doneCount = countCompletedSteps(steps);
  const ratio = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;

  const styles = useMemo(
    () => ({
      card: {
        gap: 8,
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
      },
      title: {
        color: theme.colors.foreground,
        fontWeight: "600" as const,
        fontSize: 13,
      },
      progress: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
      barTrack: {
        height: 4,
        borderRadius: 2,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden" as const,
      },
      barFill: {
        height: 4,
        borderRadius: 2,
        backgroundColor:
          doneCount === steps.length && steps.length > 0
            ? theme.colors.statusSuccess
            : theme.colors.accent,
      },
      row: {
        flexDirection: "row" as const,
        alignItems: "flex-start" as const,
        gap: 8,
        paddingVertical: 2,
      },
      iconBox: {
        paddingTop: 2,
      },
      stepText: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 18,
        flex: 1,
      },
      stepTextActive: {
        color: theme.colors.foreground,
        fontWeight: "600" as const,
        fontSize: 13,
        lineHeight: 18,
        flex: 1,
      },
      stepTextMuted: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        lineHeight: 18,
        flex: 1,
      },
      stepTextSkipped: {
        color: theme.colors.foregroundMuted,
        textDecorationLine: "line-through" as const,
        fontSize: 13,
        lineHeight: 18,
        flex: 1,
      },
    }),
    [theme, doneCount, steps.length],
  );

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Icon name="ListChecks" size={14} color={theme.colors.accent} />
          <Text style={styles.title}>Tasks</Text>
        </View>
        <Text style={styles.progress}>
          {doneCount}/{steps.length}
        </Text>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${ratio}%` }]} />
      </View>
      {steps.map((step, index) => {
        const textStyle =
          step.status === "in_progress"
            ? styles.stepTextActive
            : step.status === "skipped"
              ? styles.stepTextSkipped
              : step.status === "done"
                ? styles.stepTextMuted
                : styles.stepText;
        return (
          <View key={`${index}:${step.title}`} style={styles.row}>
            <View style={styles.iconBox}>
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
}

export function AgySubagentCallCard({ item, theme }: PluginTimelineItemProps<SubagentCallData>) {
  const { role, typeName, model, prompt, status } = item.data;
  const [expanded, setExpanded] = useState(false);

  const statusColor =
    status === "running"
      ? theme.colors.accent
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
    [theme],
  );

  const showToggle = prompt.length > 140;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Icon name="Bot" size={14} color={statusColor} />
          <Text style={styles.role} numberOfLines={1}>
            {role}
          </Text>
        </View>
        <View style={styles.badges}>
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
