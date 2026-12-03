// Exact Paseo StatusRing timing & opacity constants
// (`packages/app/src/components/status-ring/geometry.ts`).
export const STATUS_RING_PERIOD_MS = 900;
export const STATUS_RING_STEPS = 27;
export const STATUS_RING_STEP_MS = STATUS_RING_PERIOD_MS / STATUS_RING_STEPS;
export const STATUS_RING_TRACK_OPACITY = 0.3;
export const STATUS_RING_HEAD_OPACITY = 0.9;

const TIMELINE_ORIGIN_MS = 0;

export interface WebAnimationKeyframe {
  transform: string;
  easing?: string;
}

export interface WebAnimationOptions {
  duration: number;
  iterations: number;
}

export interface WebAnimationLike {
  readonly playState?: string;
  startTime: number | null;
  cancel(): void;
}

export interface WebAnimatableElement {
  animate(
    keyframes: readonly WebAnimationKeyframe[],
    options: WebAnimationOptions,
  ): WebAnimationLike;
}

export interface IntersectionObserverEntryLike {
  readonly isIntersecting: boolean;
}

export interface IntersectionObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}

export type IntersectionObserverConstructorLike = new (
  callback: (entries: readonly IntersectionObserverEntryLike[]) => void,
) => IntersectionObserverLike;

export interface DocumentVisibilityLike {
  readonly visibilityState?: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface WebRingMotionEnvironment {
  readonly IntersectionObserver?: IntersectionObserverConstructorLike;
  readonly document?: DocumentVisibilityLike;
}

export const WEB_RING_KEYFRAMES: readonly WebAnimationKeyframe[] = [
  { transform: "rotate(0deg)", easing: `steps(${STATUS_RING_STEPS})` },
  { transform: "rotate(360deg)" },
];

export function isWebAnimatableElement(value: unknown): value is WebAnimatableElement {
  return (
    typeof value === "object" &&
    value !== null &&
    "animate" in value &&
    typeof (value as { animate?: unknown }).animate === "function"
  );
}

function defaultWebEnvironment(): WebRingMotionEnvironment {
  const g = globalThis as unknown as {
    IntersectionObserver?: IntersectionObserverConstructorLike;
    document?: DocumentVisibilityLike;
  };
  return {
    IntersectionObserver:
      typeof g.IntersectionObserver === "function" ? g.IntersectionObserver : undefined,
    document:
      g.document &&
      typeof g.document.addEventListener === "function" &&
      typeof g.document.removeEventListener === "function"
        ? g.document
        : undefined,
  };
}

/**
 * Drives a Web StatusRing via the browser's Web Animations API on the compositor
 * thread, anchored to the document timeline origin (`startTime = 0`) so every
 * ring stays in phase with Paseo's own StatusRing.
 *
 * Also observes `IntersectionObserver` and `document.visibilitychange` so rings
 * inside Paseo's `RetainedPanel` (`display: none`) pause while hidden and cleanly
 * restart when the panel becomes visible again, even without React remounting.
 */
export function attachWebRingAnimation(
  rotator: WebAnimatableElement,
  observedTarget: unknown = rotator,
  env: WebRingMotionEnvironment = defaultWebEnvironment(),
): () => void {
  let disposed = false;
  let animation: WebAnimationLike | null = null;
  let isIntersecting = true;
  let isDocumentVisible = env.document?.visibilityState !== "hidden";

  const stop = () => {
    if (!animation) return;
    animation.cancel();
    animation = null;
  };

  const start = () => {
    if (disposed || !isIntersecting || !isDocumentVisible) return;
    if (animation && (animation.playState === undefined || animation.playState === "running")) {
      return;
    }
    animation?.cancel();
    const next = rotator.animate(WEB_RING_KEYFRAMES, {
      duration: STATUS_RING_PERIOD_MS,
      iterations: Number.POSITIVE_INFINITY,
    });
    try {
      next.startTime = TIMELINE_ORIGIN_MS;
    } catch {
      // Ignore partial Web Animations implementations with read-only startTime.
    }
    animation = next;
  };

  const sync = () => {
    if (disposed || !isIntersecting || !isDocumentVisible) {
      stop();
    } else {
      start();
    }
  };

  let observer: IntersectionObserverLike | null = null;
  if (env.IntersectionObserver) {
    try {
      observer = new env.IntersectionObserver((entries) => {
        if (disposed || entries.length === 0) return;
        const latest = entries[entries.length - 1];
        isIntersecting = latest.isIntersecting;
        sync();
      });
      observer.observe(observedTarget);
    } catch {
      observer = null;
    }
  }

  const handleVisibilityChange = () => {
    if (disposed) return;
    isDocumentVisible = env.document?.visibilityState !== "hidden";
    sync();
  };
  env.document?.addEventListener("visibilitychange", handleVisibilityChange);

  sync();

  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    observer = null;
    env.document?.removeEventListener("visibilitychange", handleVisibilityChange);
    stop();
  };
}

export interface NativeLoopHandle {
  stop(): void;
}

export interface AppStateSubscriptionLike {
  remove(): void;
}

export interface AppStateLike {
  readonly currentState?: string;
  addEventListener(
    type: "change",
    listener: (nextState: string) => void,
  ): AppStateSubscriptionLike;
}

function isForegroundAppState(state: string | undefined): boolean {
  return state !== "background" && state !== "inactive";
}

/**
 * Runs a per-instance native animation loop and cleanly stops/restarts it across
 * app background/foreground transitions and component unmount/suspend cycles.
 */
export function attachNativeRingAnimation(
  startLoop: () => NativeLoopHandle,
  appState?: AppStateLike,
): () => void {
  let disposed = false;
  let activeLoop: NativeLoopHandle | null = null;

  const stop = () => {
    if (!activeLoop) return;
    activeLoop.stop();
    activeLoop = null;
  };

  const start = () => {
    if (disposed || activeLoop) return;
    activeLoop = startLoop();
  };

  const sync = (state: string | undefined) => {
    if (disposed || !isForegroundAppState(state)) {
      stop();
    } else {
      start();
    }
  };

  const subscription =
    appState && typeof appState.addEventListener === "function"
      ? appState.addEventListener("change", (nextState) => {
          sync(nextState);
        })
      : null;

  sync(appState?.currentState);

  return () => {
    if (disposed) return;
    disposed = true;
    subscription?.remove();
    stop();
  };
}
