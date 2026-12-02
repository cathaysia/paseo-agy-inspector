import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  getTaskLogRpc,
  stopSubagentRpc,
  stopTaskRpc,
  watchAgentInspectorSub,
  watchSummariesSub,
} from "./shared/contracts";
import { InspectorStore } from "./server/inspector-store";
import {
  createDetailSubscriptionHandler,
  createStopSubagentHandler,
  createStopTaskHandler,
  createSummarySubscriptionHandler,
  createTaskLogHandler,
} from "./server/watchers";

export default function contribute(server: PluginServerContext) {
  const store = new InspectorStore();
  server.handle(watchSummariesSub, createSummarySubscriptionHandler(store));
  server.handle(watchAgentInspectorSub, createDetailSubscriptionHandler(store));
  server.handle(getTaskLogRpc, createTaskLogHandler(store));
  server.handle(stopTaskRpc, createStopTaskHandler(store));
  server.handle(stopSubagentRpc, createStopSubagentHandler(store));
  return () => {};
}
