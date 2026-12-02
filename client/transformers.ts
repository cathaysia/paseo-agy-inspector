import type { PluginTimelineTransformerContribution } from "@getpaseo/plugin/client";
import { parseStepsValue, parseSubagentCallInput } from "../shared/parsers.ts";

type ToolCallTransformer = PluginTimelineTransformerContribution<"tool_call">["transform"];

export const transformAgyToolCall: ToolCallTransformer = ({ item }) => {
  if (item.detail.type !== "unknown") return;

  if (item.name === "update_steps") {
    const steps = parseStepsValue(item.detail.input);
    if (steps.length === 0) return;
    return {
      items: [
        {
          type: "plugin",
          kind: "agy-step-list",
          version: 1,
          data: { steps },
        },
      ],
    };
  }

  if (item.name === "invoke_subagent") {
    const subagent = parseSubagentCallInput(item.detail.input);
    if (!subagent) return;
    return {
      items: [
        {
          type: "plugin",
          kind: "agy-subagent-call",
          version: 1,
          data: {
            ...subagent,
            status: item.status,
          },
        },
      ],
    };
  }
};
