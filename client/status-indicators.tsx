import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo } from "react";
import { Animated, Easing, Platform, Text, View } from "react-native";
import type { StepItem } from "../shared/schemas";
import { resolveRunningColor } from "./presentation";

// Exact Paseo StatusRing constants (`packages/app/src/components/status-ring/geometry.ts`).
const STATUS_RING_PERIOD_MS = 900;
const STATUS_RING_TRACK_OPACITY = 0.3;
const STATUS_RING_HEAD_OPACITY = 0.9;
const USE_NATIVE_DRIVER = Platform.OS !== "web";

const sharedRotationValue = new Animated.Value(0);
const sharedRotation = sharedRotationValue.interpolate({
  inputRange: [0, 1],
  outputRange: ["0deg", "360deg"],
});

let activeRingCount = 0;
let activeLoop: Animated.CompositeAnimation | null = null;

function subscribeRingClock(): () => void {
  activeRingCount += 1;
  if (!activeLoop) {
    sharedRotationValue.setValue(0);
    activeLoop = Animated.loop(
      Animated.timing(sharedRotationValue, {
        toValue: 1,
        duration: STATUS_RING_PERIOD_MS,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );
    activeLoop.start();
  }

  return () => {
    activeRingCount = Math.max(0, activeRingCount - 1);
    if (activeRingCount === 0) {
      queueMicrotask(() => {
        if (activeRingCount === 0 && activeLoop) {
          activeLoop.stop();
          activeLoop = null;
        }
      });
    }
  };
}

export interface StatusRingProps {
  color: string;
  /** Visible ring diameter. Defaults to Paseo's 12px StatusRing. */
  ringSize?: number;
  /** Outer layout box size so the ring aligns cleanly with adjacent icons. */
  frameSize?: number;
  accessibilityLabel?: string;
}

/**
 * Recreates Paseo's running indicator: a solid center dot, faint circular track,
 * and rotating 90-degree arc synced across all mounted indicators.
 */
export function StatusRing({
  color,
  ringSize = 12,
  frameSize = ringSize,
  accessibilityLabel = "Running",
}: StatusRingProps) {
  useEffect(() => subscribeRingClock(), []);

  const geometry = useMemo(() => {
    const stroke = Math.max(1.25, Math.round((ringSize / 8) * 4) / 4);
    const dotSize = Math.max(4, Math.round(ringSize * 0.5));
    const ringInset = (frameSize - ringSize) / 2;
    const dotInset = (frameSize - dotSize) / 2;
    const radius = ringSize / 2;

    return {
      frame: {
        width: frameSize,
        height: frameSize,
        position: "relative" as const,
        flexShrink: 0,
      },
      track: {
        position: "absolute" as const,
        top: ringInset,
        left: ringInset,
        width: ringSize,
        height: ringSize,
        borderRadius: radius,
        borderWidth: stroke,
        borderStyle: "solid" as const,
        borderColor: color,
        opacity: STATUS_RING_TRACK_OPACITY,
      },
      rotator: {
        position: "absolute" as const,
        top: ringInset,
        left: ringInset,
        width: ringSize,
        height: ringSize,
        transform: [{ rotate: sharedRotation }],
      },
      arc: {
        width: ringSize,
        height: ringSize,
        borderRadius: radius,
        borderWidth: stroke,
        borderStyle: "solid" as const,
        borderColor: "transparent",
        borderTopColor: color,
        opacity: STATUS_RING_HEAD_OPACITY,
      },
      centerDot: {
        position: "absolute" as const,
        top: dotInset,
        left: dotInset,
        width: dotSize,
        height: dotSize,
        borderRadius: dotSize / 2,
        backgroundColor: color,
      },
    };
  }, [color, ringSize, frameSize]);

  return (
    <View
      style={geometry.frame}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={geometry.track} />
      <Animated.View style={geometry.rotator}>
        <View style={geometry.arc} />
      </Animated.View>
      <View style={geometry.centerDot} />
    </View>
  );
}

/**
 * Stable icon component for composer pills when tasks, subagents, or background
 * commands are actively running.
 */
export function RunningPillIcon({ size, theme }: PluginButtonIconProps) {
  return (
    <StatusRing
      color={resolveRunningColor(theme)}
      ringSize={12}
      frameSize={size}
      accessibilityLabel="Running"
    />
  );
}

export interface TaskListRowProps {
  step: StepItem;
  theme: PluginTheme;
  /** Spin the in-progress indicator; false renders Paseo's static CircleDot. */
  animateInProgress?: boolean;
  numberOfLines?: number;
}

/**
 * Matches Paseo's `TaskListRow` typography and muted hierarchy while adding
 * a spinning `StatusRing` for live in-progress steps.
 */
export function TaskListRow({
  step,
  theme,
  animateInProgress = true,
  numberOfLines,
}: TaskListRowProps) {
  const runningColor = resolveRunningColor(theme);

  const styles = useMemo(
    () => ({
      row: {
        flexDirection: "row" as const,
        alignItems: "flex-start" as const,
        gap: 8,
      },
      iconSlot: {
        width: 16,
        height: 20,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        flexShrink: 0,
      },
      mutedIcon: {
        opacity: 0.65,
      },
      pendingIcon: {
        opacity: 0.55,
      },
      text: {
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: "auto" as const,
        minWidth: 0,
        fontSize: 14,
        lineHeight: 20,
        color: theme.colors.foregroundMuted,
      },
      runningText: {
        color: theme.colors.foreground,
      },
      completedText: {
        color: theme.colors.foregroundMuted,
        opacity: 0.65,
        textDecorationLine: "line-through" as const,
      },
      failedText: {
        color: theme.colors.statusDanger,
      },
    }),
    [theme],
  );

  const renderIcon = () => {
    switch (step.status) {
      case "done":
        return (
          <View style={styles.mutedIcon}>
            <Icon name="CircleCheck" size={16} color={theme.colors.foregroundMuted} />
          </View>
        );
      case "in_progress":
        return animateInProgress ? (
          <StatusRing
            color={runningColor}
            ringSize={12}
            frameSize={16}
            accessibilityLabel={`In progress: ${step.title}`}
          />
        ) : (
          <Icon name="CircleDot" size={16} color={runningColor} />
        );
      case "failed":
        return <Icon name="XCircle" size={16} color={theme.colors.statusDanger} />;
      case "skipped":
        return (
          <View style={styles.pendingIcon}>
            <Icon name="MinusCircle" size={16} color={theme.colors.foregroundMuted} />
          </View>
        );
      default:
        return (
          <View style={styles.pendingIcon}>
            <Icon name="Circle" size={16} color={theme.colors.foregroundMuted} />
          </View>
        );
    }
  };

  const textStyle =
    step.status === "in_progress"
      ? [styles.text, styles.runningText]
      : step.status === "done" || step.status === "skipped"
        ? [styles.text, styles.completedText]
        : step.status === "failed"
          ? [styles.text, styles.failedText]
          : styles.text;

  return (
    <View style={styles.row} accessibilityLabel={step.title}>
      <View style={styles.iconSlot}>{renderIcon()}</View>
      <Text style={textStyle} numberOfLines={numberOfLines}>
        {step.title}
      </Text>
    </View>
  );
}
