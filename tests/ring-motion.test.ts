import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STATUS_RING_PERIOD_MS,
  STATUS_RING_STEPS,
  WEB_RING_KEYFRAMES,
  type AppStateLike,
  type DocumentVisibilityLike,
  type IntersectionObserverEntryLike,
  type IntersectionObserverLike,
  type NativeLoopHandle,
  type WebAnimatableElement,
  type WebAnimationLike,
  type WebAnimationOptions,
  attachNativeRingAnimation,
  attachWebRingAnimation,
  isWebAnimatableElement,
} from "../client/ring-motion.ts";

interface MockAnimation extends WebAnimationLike {
  playState: string;
  cancelCount: number;
  keyframes: unknown;
  options: WebAnimationOptions;
}

function createMockWebRig(options: { initialVisibility?: string; readOnlyStartTime?: boolean } = {}) {
  const animations: MockAnimation[] = [];
  const rotator: WebAnimatableElement = {
    animate(keyframes, animOptions) {
      let startTimeValue: number | null = null;
      const anim: MockAnimation = {
        playState: "running",
        cancelCount: 0,
        keyframes,
        options: animOptions,
        get startTime() {
          return startTimeValue;
        },
        set startTime(value: number | null) {
          if (options.readOnlyStartTime) {
            throw new TypeError("read-only startTime");
          }
          startTimeValue = value;
        },
        cancel() {
          anim.cancelCount += 1;
          anim.playState = "idle";
        },
      };
      animations.push(anim);
      return anim;
    },
  };

  let observerCallback: ((entries: readonly IntersectionObserverEntryLike[]) => void) | null = null;
  const observedTargets: unknown[] = [];
  let disconnectCount = 0;

  class MockIntersectionObserver implements IntersectionObserverLike {
    constructor(callback: (entries: readonly IntersectionObserverEntryLike[]) => void) {
      observerCallback = callback;
    }
    observe(target: unknown) {
      observedTargets.push(target);
    }
    disconnect() {
      disconnectCount += 1;
    }
  }

  let visibilityState = options.initialVisibility ?? "visible";
  const visibilityListeners = new Set<() => void>();
  const mockDocument: DocumentVisibilityLike = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(_type, listener) {
      visibilityListeners.add(listener);
    },
    removeEventListener(_type, listener) {
      visibilityListeners.delete(listener);
    },
  };

  return {
    rotator,
    animations,
    observedTargets,
    get disconnectCount() {
      return disconnectCount;
    },
    get visibilityListenerCount() {
      return visibilityListeners.size;
    },
    env: {
      IntersectionObserver: MockIntersectionObserver,
      document: mockDocument,
    },
    emitIntersection(entries: readonly IntersectionObserverEntryLike[]) {
      observerCallback?.(entries);
    },
    setDocumentVisibility(next: string) {
      visibilityState = next;
      for (const listener of [...visibilityListeners]) {
        listener();
      }
    },
  };
}

describe("web status-ring motion", () => {
  it("validates animatable elements via isWebAnimatableElement", () => {
    assert.equal(isWebAnimatableElement(null), false);
    assert.equal(isWebAnimatableElement(undefined), false);
    assert.equal(isWebAnimatableElement("div"), false);
    assert.equal(isWebAnimatableElement({}), false);
    assert.equal(isWebAnimatableElement({ animate: "not-a-fn" }), false);
    assert.equal(isWebAnimatableElement({ animate: () => ({}) }), true);
  });

  it("starts a compositor animation synced to timeline origin and restarts across retained-panel hiding", () => {
    const rig = createMockWebRig();
    const frameTarget = { kind: "frame" };

    const dispose = attachWebRingAnimation(rig.rotator, frameTarget, rig.env);
    assert.deepEqual(rig.observedTargets, [frameTarget]);
    assert.equal(rig.animations.length, 1);
    assert.deepEqual(rig.animations[0].keyframes, WEB_RING_KEYFRAMES);
    assert.deepEqual(rig.animations[0].options, {
      duration: STATUS_RING_PERIOD_MS,
      iterations: Number.POSITIVE_INFINITY,
    });
    assert.equal(rig.animations[0].startTime, 0);
    assert.equal(STATUS_RING_STEPS, 27);

    // Redundant intersecting event does not churn an already-running animation.
    rig.emitIntersection([{ isIntersecting: true }]);
    assert.equal(rig.animations.length, 1);
    assert.equal(rig.animations[0].cancelCount, 0);

    // Switching away hides RetainedPanel (display: none -> isIntersecting: false).
    rig.emitIntersection([{ isIntersecting: false }]);
    assert.equal(rig.animations[0].cancelCount, 1);

    // Switching back shows RetainedPanel (display: flex -> isIntersecting: true).
    rig.emitIntersection([{ isIntersecting: true }]);
    assert.equal(rig.animations.length, 2);
    assert.equal(rig.animations[1].startTime, 0);
    assert.equal(rig.animations[1].playState, "running");

    // Batched intersection events respect the latest entry.
    rig.emitIntersection([{ isIntersecting: true }, { isIntersecting: false }]);
    assert.equal(rig.animations[1].cancelCount, 1);
    rig.emitIntersection([{ isIntersecting: false }, { isIntersecting: true }]);
    assert.equal(rig.animations.length, 3);
    assert.equal(rig.animations[2].playState, "running");

    // If the browser externally idles the animation, next visible signal restarts it.
    rig.animations[2].playState = "idle";
    rig.emitIntersection([{ isIntersecting: true }]);
    assert.equal(rig.animations.length, 4);
    assert.equal(rig.animations[2].cancelCount, 1);
    assert.equal(rig.animations[3].playState, "running");

    dispose();
    assert.equal(rig.animations[3].cancelCount, 1);
    assert.equal(rig.disconnectCount, 1);
    assert.equal(rig.visibilityListenerCount, 0);

    // Late callbacks after disposal (or double dispose) are ignored.
    dispose();
    rig.emitIntersection([{ isIntersecting: true }]);
    rig.setDocumentVisibility("visible");
    assert.equal(rig.animations.length, 4);
  });

  it("handles Suspense / react-freeze suspend and resume cycles cleanly", () => {
    const rig = createMockWebRig();
    const frameTarget = { kind: "frame" };

    // Initial mount.
    const disposeFirst = attachWebRingAnimation(rig.rotator, frameTarget, rig.env);
    assert.equal(rig.animations.length, 1);
    assert.equal(rig.animations[0].playState, "running");

    // Switching to another task suspends the chat via <Freeze freeze={true}>.
    disposeFirst();
    assert.equal(rig.animations[0].cancelCount, 1);
    assert.equal(rig.disconnectCount, 1);
    assert.equal(rig.visibilityListenerCount, 0);

    // Switching back resumes <Freeze freeze={false}> and re-runs layout effect.
    const disposeSecond = attachWebRingAnimation(rig.rotator, frameTarget, rig.env);
    assert.equal(rig.animations.length, 2);
    assert.equal(rig.animations[1].playState, "running");
    assert.equal(rig.animations[1].startTime, 0);

    disposeSecond();
    assert.equal(rig.animations[1].cancelCount, 1);
  });

  it("pauses when document is hidden and respects both viewport and document visibility", () => {
    const rig = createMockWebRig({ initialVisibility: "hidden" });

    const dispose = attachWebRingAnimation(rig.rotator, rig.rotator, rig.env);
    assert.equal(rig.animations.length, 0);

    // Becoming visible while intersecting starts the animation.
    rig.setDocumentVisibility("visible");
    assert.equal(rig.animations.length, 1);
    assert.equal(rig.animations[0].playState, "running");

    // Hiding the viewport cancels the animation; document visibility alone won't restart it.
    rig.emitIntersection([{ isIntersecting: false }]);
    assert.equal(rig.animations[0].cancelCount, 1);
    rig.setDocumentVisibility("hidden");
    rig.setDocumentVisibility("visible");
    assert.equal(rig.animations.length, 1);

    // Returning to viewport while document is visible restarts it.
    rig.emitIntersection([{ isIntersecting: true }]);
    assert.equal(rig.animations.length, 2);
    assert.equal(rig.animations[1].playState, "running");

    dispose();
  });

  it("tolerates missing observers/document and read-only Animation.startTime", () => {
    const rig = createMockWebRig({ readOnlyStartTime: true });
    const dispose = attachWebRingAnimation(rig.rotator, rig.rotator, {});
    assert.equal(rig.animations.length, 1);
    assert.equal(rig.animations[0].playState, "running");
    dispose();
    assert.equal(rig.animations[0].cancelCount, 1);
  });
});

describe("native status-ring motion", () => {
  it("runs per-instance loop and pauses/restarts cleanly across AppState and suspend cycles", () => {
    let currentState = "active";
    const listeners = new Set<(next: string) => void>();
    let removeCount = 0;

    const appState: AppStateLike = {
      get currentState() {
        return currentState;
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
        return {
          remove() {
            listeners.delete(listener);
            removeCount += 1;
          },
        };
      },
    };

    const emitState = (next: string) => {
      currentState = next;
      for (const listener of [...listeners]) {
        listener(next);
      }
    };

    const loops: Array<{ stopCount: number }> = [];
    const startLoop = (): NativeLoopHandle => {
      const record = { stopCount: 0 };
      loops.push(record);
      return {
        stop() {
          record.stopCount += 1;
        },
      };
    };

    const dispose = attachNativeRingAnimation(startLoop, appState);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].stopCount, 0);

    // Redundant active notification does not restart an already running loop.
    emitState("active");
    assert.equal(loops.length, 1);

    // Backgrounding pauses the loop; further background transitions are no-ops.
    emitState("inactive");
    assert.equal(loops[0].stopCount, 1);
    emitState("background");
    assert.equal(loops[0].stopCount, 1);

    // Returning to foreground starts a fresh loop.
    emitState("active");
    assert.equal(loops.length, 2);
    assert.equal(loops[1].stopCount, 0);

    // Unmount / suspend stops the loop and removes listener.
    dispose();
    assert.equal(loops[1].stopCount, 1);
    assert.equal(removeCount, 1);
    assert.equal(listeners.size, 0);

    // Late events / double dispose are no-ops.
    dispose();
    emitState("active");
    assert.equal(loops.length, 2);

    // Mounting while backgrounded waits until returning to foreground.
    currentState = "background";
    const disposeBg = attachNativeRingAnimation(startLoop, appState);
    assert.equal(loops.length, 2);
    emitState("active");
    assert.equal(loops.length, 3);
    disposeBg();
    assert.equal(loops[2].stopCount, 1);
  });
});
