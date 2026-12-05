import type { ComponentType, ReactNode } from "react";
import {
  Pressable,
  ScrollView as NativeScrollView,
  Text,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  LoaderCircle,
  ListChecks,
  Workflow,
  Bot,
  Terminal,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CircleCheck,
  Check,
  CheckSquare,
  XCircle,
  CheckCircle2,
  Ban,
  Clock,
  Square,
  PanelRight,
  X,
  Copy,
  RefreshCw,
  FileText,
  TriangleAlert,
  Wrench,
  ArrowRight,
  Columns3,
  ListTree,
  SquareTerminal,
  Circle,
  MinusCircle,
} from "lucide-react";
import type { PluginIconProps } from "@getpaseo/plugin";

const ICONS: Record<string, ComponentType<PluginIconProps>> = {
  LoaderCircle,
  ListChecks,
  Workflow,
  Bot,
  Terminal,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CircleCheck,
  Check,
  CheckSquare,
  XCircle,
  CheckCircle2,
  Ban,
  Clock,
  Square,
  PanelRight,
  X,
  Copy,
  RefreshCw,
  FileText,
  TriangleAlert,
  Wrench,
  ArrowRight,
  Columns3,
  ListTree,
  SquareTerminal,
  Circle,
  MinusCircle,
};

interface IconProps extends Partial<PluginIconProps> {
  name?: string;
  icon?: unknown;
}

export function Icon({ name, size = 14, color = "currentColor" }: IconProps) {
  const Component = name ? ICONS[name] : undefined;
  if (!Component) return null;
  return <Component size={size} color={color} />;
}

export interface ToastApi {
  show(message: string, options?: { variant?: string }): void;
  error(message: string): void;
}

export function useToast(): ToastApi {
  return {
    show(message) {
      console.info(`[Storybook toast] ${message}`);
    },
    error(message) {
      console.error(`[Storybook toast] ${message}`);
    },
  };
}

export async function copyText(text: string): Promise<void> {
  const clipboard = (
    globalThis.navigator as unknown as {
      clipboard?: { writeText(text: string): Promise<void> };
    }
  )?.clipboard;
  if (clipboard) {
    await clipboard.writeText(text);
  }
}

export function ScrollView({
  children,
  contentContainerStyle,
  ...props
}: Omit<ScrollViewProps, "contentContainerStyle"> & {
  children?: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <NativeScrollView {...props}>
      <View style={contentContainerStyle}>{children}</View>
    </NativeScrollView>
  );
}

export { Pressable, Text, View };
