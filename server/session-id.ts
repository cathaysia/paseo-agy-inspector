import os from "node:os";
import path from "node:path";
import type { PaseoApi } from "@getpaseo/client";

const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function defaultBrainRoot(): string {
  return (
    process.env.ANTIGRAVITY_BRAIN_DIR?.trim() ||
    path.join(os.homedir(), ".gemini", "antigravity-cli", "brain")
  );
}

export function extractAgyConversationId(rawSessionId: string | null | undefined): string | null {
  if (!rawSessionId) return null;
  const trimmed = rawSessionId.trim();
  if (!trimmed) return null;

  const candidateJson = trimmed.startsWith("plugin:") ? trimmed.slice("plugin:".length) : trimmed;
  if (candidateJson.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(candidateJson);
      if (typeof parsed === "object" && parsed !== null) {
        const obj = parsed as Record<string, unknown>;
        const data =
          typeof obj.data === "object" && obj.data !== null
            ? (obj.data as Record<string, unknown>)
            : obj;
        const id =
          typeof data.sessionId === "string"
            ? data.sessionId
            : typeof data.conversationId === "string"
              ? data.conversationId
              : null;
        if (id && SAFE_ID_PATTERN.test(id)) return id;
      }
    } catch {
      return null;
    }
    return null;
  }

  return SAFE_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export interface BrainPaths {
  conversationDir: string;
  transcriptPath: string;
  tasksDir: string;
}

export function resolveBrainPaths(
  conversationId: string,
  brainRoot = defaultBrainRoot(),
): BrainPaths | null {
  if (!SAFE_ID_PATTERN.test(conversationId)) return null;
  const root = path.resolve(brainRoot);
  const conversationDir = path.resolve(root, conversationId);
  const relative = path.relative(root, conversationDir);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  const sysDir = path.join(conversationDir, ".system_generated");
  return {
    conversationDir,
    transcriptPath: path.join(sysDir, "logs", "transcript.jsonl"),
    tasksDir: path.join(sysDir, "tasks"),
  };
}

export function resolveSafeFileUriPath(
  rawUriOrPath: string | undefined,
  brainRoot = defaultBrainRoot(),
): string | null {
  if (!rawUriOrPath) return null;
  const trimmed = rawUriOrPath.trim();
  let fsPath: string;
  if (trimmed.startsWith("file://")) {
    try {
      fsPath = decodeURIComponent(trimmed.slice("file://".length));
    } catch {
      return null;
    }
  } else {
    fsPath = trimmed;
  }
  if (!path.isAbsolute(fsPath)) return null;
  const root = path.resolve(brainRoot);
  const resolved = path.resolve(fsPath);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return resolved;
}

export async function resolveAgentSession(
  paseo: PaseoApi,
  agentId: string,
): Promise<{ sessionId: string | null; provider: string | null; workspaceId: string | null }> {
  const handle = paseo.agents.ref(agentId);
  const current = handle.current();
  if (current) {
    const id = extractAgyConversationId(current.runtimeInfo?.sessionId);
    if (id || current.provider !== "antigravity") {
      return {
        sessionId: current.provider === "antigravity" ? id : null,
        provider: current.provider,
        workspaceId: current.workspaceId ?? null,
      };
    }
  }
  const refreshed = await handle.refresh().catch(() => null);
  const agent = refreshed?.agent ?? handle.current();
  if (!agent) {
    return { sessionId: null, provider: null, workspaceId: null };
  }
  return {
    sessionId:
      agent.provider === "antigravity"
        ? extractAgyConversationId(agent.runtimeInfo?.sessionId)
        : null,
    provider: agent.provider,
    workspaceId: agent.workspaceId ?? null,
  };
}
