import React, { useEffect, useRef, useState } from 'react';
import { APP_CONFIG, IDLE_TIMELINE_CONFIG, type IdleBehaviorType } from '../config';

export const MASCOT_STATES = {
  IDLE: 'idle',
  TALKING: 'talking',
  LISTENING: 'listening',
  THINKING: 'thinking',
  HAPPY: 'happy',
  CELEBRATE: 'celebrate',
  RETRY: 'retry',
  WAVE: 'wave',
  POINT: 'point',
  SLEEPY: 'sleepy',
} as const;

export type MascotState = (typeof MASCOT_STATES)[keyof typeof MASCOT_STATES];

export interface MascotAssetEntry {
  src: string;
  blink?: string;
}

export const MASCOT_ASSETS: Record<MascotState | 'icon', MascotAssetEntry> = {
  idle: { src: '/mascot/mithu_idle.png' },
  talking: { src: '/mascot/mithu_talking.png' },
  listening: { src: '/mascot/mithu_listening.png' },
  thinking: { src: '/mascot/mithu_thinking.png' },
  happy: { src: '/mascot/mithu_happy.png' },
  celebrate: { src: '/mascot/mithu_celebrate.png' },
  retry: { src: '/mascot/mithu_retry.png' },
  wave: { src: '/mascot/mithu_wave.png' },
  point: { src: '/mascot/mithu_point.png' },
  sleepy: { src: '/mascot/mithu_sleepy.png' },
  icon: { src: '/mascot/mithu_icon.png' },
};

export function hasBlinkAssetForState(state: MascotState): boolean {
  const blinkSrc = MASCOT_ASSETS[state]?.blink;
  return typeof blinkSrc === 'string' && blinkSrc.trim().length > 0;
}

export interface ActiveIdleBehavior {
  name: string;
  label: string;
  type: IdleBehaviorType;
  pose: MascotState;
  duration: number;
  direction: 'left' | 'right';
  runKey: number;
}

export interface MascotProps {
  state: MascotState;
  mouthOpen?: number; // 0 to 100
  size?: number;
  className?: string;
  activeIdleBehavior?: ActiveIdleBehavior | null;
  idleQuietMode?: boolean;
  animationsPaused?: boolean;
  reducedMotion?: boolean;
}

// Cache probe results so preloaded PNGs switch without flicker
const assetAvailabilityCache = new Map<string, boolean>();

function preloadAsset(src: string, onReady?: (ok: boolean) => void) {
  if (!src) {
    onReady?.(false);
    return;
  }
  if (assetAvailabilityCache.has(src)) {
    onReady?.(assetAvailabilityCache.get(src) === true);
    return;
  }
  const img = new Image();
  img.onload = () => {
    const ok = img.naturalWidth > 0;
    assetAvailabilityCache.set(src, ok);
    onReady?.(ok);
  };
  img.onerror = () => {
    assetAvailabilityCache.set(src, false);
    onReady?.(false);
  };
  img.src = src;
}

function useAssetAvailable(src: string): boolean {
  const [available, setAvailable] = useState<boolean>(() => {
    return assetAvailabilityCache.get(src) ?? false;
  });

  useEffect(() => {
    if (assetAvailabilityCache.has(src)) {
      setAvailable(assetAvailabilityCache.get(src) === true);
      return;
    }

    let cancelled = false;
    preloadAsset(src, (ok) => {
      if (!cancelled) setAvailable(ok);
    });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return available;
}

export const Mascot: React.FC<MascotProps> = ({
  state,
  mouthOpen = 0,
  size = 188,
  className = '',
  activeIdleBehavior = null,
  idleQuietMode = false,
  animationsPaused = false,
  reducedMotion = false,
}) => {
  const clampedMouth = Math.max(0, Math.min(100, mouthOpen));

  // Preload every pose image (and any optional blink image) on mount so pose swaps never flicker
  useEffect(() => {
    Object.values(MASCOT_ASSETS).forEach((entry) => {
      preloadAsset(entry.src);
      if (entry.blink) preloadAsset(entry.blink);
    });
  }, []);

  // Determine displayed pose & image source
  const idleOverridePose =
    !reducedMotion && !idleQuietMode && activeIdleBehavior && state === MASCOT_STATES.IDLE
      ? activeIdleBehavior.pose
      : null;

  const displayState: MascotState = idleOverridePose ?? state;

  const targetAssetSrc = (() => {
    if (state === MASCOT_STATES.TALKING) {
      return clampedMouth >= 50 ? MASCOT_ASSETS.talking.src : MASCOT_ASSETS.idle.src;
    }
    if (
      activeIdleBehavior?.type === 'fake_blink' &&
      state === MASCOT_STATES.IDLE &&
      MASCOT_ASSETS[displayState]?.blink
    ) {
      return MASCOT_ASSETS[displayState].blink!;
    }
    return MASCOT_ASSETS[displayState].src;
  })();

  const hasCustomImage = useAssetAvailable(targetAssetSrc);

  // Stacked two-layer A/B crossfade (no snap/flash, instant on rapid speech mouth flaps)
  const [layerState, setLayerState] = useState<{
    slotA: string;
    slotB: string;
    activeSlot: 'A' | 'B';
    instant: boolean;
  }>(() => ({
    slotA: targetAssetSrc,
    slotB: targetAssetSrc,
    activeSlot: 'A',
    instant: true,
  }));

  const prevMainStateRef = useRef<MascotState>(state);

  useEffect(() => {
    const isMouthFlap =
      state === MASCOT_STATES.TALKING && prevMainStateRef.current === MASCOT_STATES.TALKING;
    prevMainStateRef.current = state;

    setLayerState((prev) => {
      const currentShown = prev.activeSlot === 'A' ? prev.slotA : prev.slotB;
      if (targetAssetSrc === currentShown) return prev;

      if (isMouthFlap) {
        return {
          slotA: targetAssetSrc,
          slotB: targetAssetSrc,
          activeSlot: 'A',
          instant: true,
        };
      }

      if (prev.activeSlot === 'A') {
        return { slotA: prev.slotA, slotB: targetAssetSrc, activeSlot: 'B', instant: false };
      }
      return { slotA: targetAssetSrc, slotB: prev.slotB, activeSlot: 'A', instant: false };
    });
  }, [targetAssetSrc, state]);

  // Determine active transform class & duration on the behavior wrapper
  const behaviorAnim = (() => {
    if (reducedMotion) {
      return { className: '', durationMs: undefined as number | undefined, key: 'reduced' };
    }

    // Wake hop or explicit tiny_hop override during non-listening states
    if (
      activeIdleBehavior &&
      activeIdleBehavior.type === 'tiny_hop' &&
      (state === MASCOT_STATES.IDLE || state === MASCOT_STATES.WAVE)
    ) {
      return {
        className: 'mithu-idle-tiny-hop',
        durationMs: activeIdleBehavior.duration,
        key: `hop-${activeIdleBehavior.runKey}`,
      };
    }

    if (state === MASCOT_STATES.IDLE) {
      if (idleQuietMode) {
        return { className: 'mithu-idle-slow-bob', durationMs: undefined, key: 'quiet-slow-bob' };
      }
      if (!activeIdleBehavior) {
        return { className: '', durationMs: undefined, key: 'idle-base' };
      }
      switch (activeIdleBehavior.type) {
        case 'bob':
          return {
            className: 'mithu-idle-bob',
            durationMs: activeIdleBehavior.duration,
            key: `bob-${activeIdleBehavior.runKey}`,
          };
        case 'head_tilt':
          return {
            className: 'mithu-idle-head-tilt',
            durationMs: activeIdleBehavior.duration,
            key: `tilt-${activeIdleBehavior.runKey}`,
          };
        case 'look_around':
          return {
            className:
              activeIdleBehavior.direction === 'left'
                ? 'mithu-idle-look-left'
                : 'mithu-idle-look-right',
            durationMs: activeIdleBehavior.duration,
            key: `look-${activeIdleBehavior.runKey}`,
          };
        case 'fake_blink':
          return {
            className: 'mithu-idle-fake-blink',
            durationMs: activeIdleBehavior.duration,
            key: `blink-${activeIdleBehavior.runKey}`,
          };
        case 'pose_swap':
          return {
            className: 'mithu-idle-bob',
            durationMs: activeIdleBehavior.duration,
            key: `pose-${activeIdleBehavior.runKey}`,
          };
        default:
          return { className: '', durationMs: undefined, key: 'idle-base' };
      }
    }

    switch (state) {
      case MASCOT_STATES.HAPPY:
      case MASCOT_STATES.CELEBRATE:
        return { className: 'mithu-anim-hop', durationMs: undefined, key: 'state-hop' };
      case MASCOT_STATES.LISTENING:
        return { className: 'mithu-anim-listen', durationMs: undefined, key: 'state-listen' };
      case MASCOT_STATES.RETRY:
        return { className: 'mithu-anim-retry', durationMs: undefined, key: 'state-retry' };
      case MASCOT_STATES.THINKING:
        return { className: 'mithu-anim-think', durationMs: undefined, key: 'state-think' };
      case MASCOT_STATES.SLEEPY:
        return { className: 'mithu-idle-slow-bob', durationMs: undefined, key: 'state-sleepy' };
      default:
        return { className: 'mithu-anim-bob', durationMs: undefined, key: 'state-bob' };
    }
  })();

  const shadowAnim = (() => {
    if (reducedMotion) return { className: 'mithu-shadow-breathe', durationMs: undefined };
    if (behaviorAnim.className === 'mithu-idle-tiny-hop' || behaviorAnim.className === 'mithu-anim-hop') {
      return {
        className: 'mithu-shadow-hop',
        durationMs: behaviorAnim.durationMs ?? 850,
      };
    }
    if (
      behaviorAnim.className === 'mithu-idle-bob' ||
      behaviorAnim.className === 'mithu-anim-bob'
    ) {
      return {
        className: 'mithu-shadow-bob',
        durationMs: behaviorAnim.durationMs ?? 2800,
      };
    }
    return { className: 'mithu-shadow-breathe', durationMs: undefined };
  })();

  const { body, belly, beak, saffron, outline, blush } = APP_CONFIG.palette;

  // Compute dynamic beak rotation from mouthOpen (0 - 100) for SVG fallback
  const lowerJawAngle = state === MASCOT_STATES.TALKING ? (clampedMouth / 100) * 28 : 0;
  const upperJawAngle = state === MASCOT_STATES.TALKING ? -(clampedMouth / 100) * 7 : 0;
  const mouthGap = state === MASCOT_STATES.TALKING ? (clampedMouth / 100) * 8 : 0;

  const crossfadeDuration = layerState.instant
    ? '0ms'
    : activeIdleBehavior?.type === 'fake_blink'
      ? '120ms'
      : `${IDLE_TIMELINE_CONFIG.poseCrossfadeMs}ms`;

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${
        animationsPaused ? 'mithu-animations-paused' : ''
      } ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${APP_CONFIG.mascotName} is ${displayState}`}
    >
      {/* Reactive soft ground shadow under Mithu (transform + opacity only) */}
      <div
        aria-hidden="true"
        key={`shadow-${behaviorAnim.key}`}
        className={`absolute bottom-[3%] left-1/2 -translate-x-1/2 w-[56%] h-[8%] rounded-full bg-[#23304A] blur-[3px] pointer-events-none ${shadowAnim.className}`}
        style={
          shadowAnim.durationMs
            ? { animationDuration: `${shadowAnim.durationMs}ms` }
            : undefined
        }
      />

      {/* Listening pulse ring */}
      {state === MASCOT_STATES.LISTENING && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-2 rounded-full border-4 border-[#2BB39A]/50 mithu-anim-pulse-ring pointer-events-none"
          />
          <span
            aria-hidden="true"
            className="absolute inset-5 rounded-full border-2 border-[#F5A623]/60 mithu-anim-pulse-ring pointer-events-none"
            style={{ animationDelay: '0.45s' }}
          />
        </>
      )}

      {/* Celebrate confetti particles */}
      {state === MASCOT_STATES.CELEBRATE && (
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-visible">
          <span
            className="absolute top-1 left-4 w-3 h-3 rounded-sm bg-[#F5A623] mithu-anim-confetti"
            style={{ animationDelay: '0s' }}
          />
          <span
            className="absolute top-0 right-5 w-2.5 h-4 rounded-sm bg-[#E8574A] mithu-anim-confetti"
            style={{ animationDelay: '0.25s' }}
          />
          <span
            className="absolute top-6 left-1 w-2.5 h-2.5 rounded-full bg-[#2BB39A] mithu-anim-confetti"
            style={{ animationDelay: '0.5s' }}
          />
          <span
            className="absolute top-5 right-1 w-3 h-2.5 rounded-sm bg-[#23304A] mithu-anim-confetti"
            style={{ animationDelay: '0.7s' }}
          />
          <span
            className="absolute -top-2 left-1/2 w-2.5 h-3.5 rounded-sm bg-[#F5A623] mithu-anim-confetti"
            style={{ animationDelay: '0.35s' }}
          />
        </div>
      )}

      {/* Thinking dots */}
      {displayState === MASCOT_STATES.THINKING && (
        <div
          aria-hidden="true"
          className="absolute -top-1 right-3 z-10 flex items-center gap-1.5 bg-white border-2 border-[#23304A] rounded-full px-2.5 py-1 shadow-sm"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#23304A] animate-bounce" />
          <span
            className="w-1.5 h-1.5 rounded-full bg-[#2BB39A] animate-bounce"
            style={{ animationDelay: '0.15s' }}
          />
          <span
            className="w-1.5 h-1.5 rounded-full bg-[#F5A623] animate-bounce"
            style={{ animationDelay: '0.3s' }}
          />
        </div>
      )}

      {/* Sleepy Zs */}
      {state === MASCOT_STATES.SLEEPY && (
        <div
          aria-hidden="true"
          className="absolute top-2 right-4 z-10 pointer-events-none font-bold text-[#23304A]"
        >
          <span className="inline-block text-base mithu-anim-sleep-z">z</span>
          <span
            className="inline-block text-xl ml-1 mithu-anim-sleep-z"
            style={{ animationDelay: '0.9s' }}
          >
            Z
          </span>
        </div>
      )}

      {hasCustomImage ? (
        /* Nested GPU transform wrappers: continuous breathe -> discrete behavior -> stacked A/B pose crossfade */
        <div className="relative w-full h-full mithu-idle-breathe">
          <div
            key={behaviorAnim.key}
            className={`relative w-full h-full ${behaviorAnim.className}`}
            style={
              behaviorAnim.durationMs
                ? { animationDuration: `${behaviorAnim.durationMs}ms` }
                : undefined
            }
          >
            <img
              src={layerState.slotA}
              alt={`${APP_CONFIG.mascotName} mascot (${displayState})`}
              referrerPolicy="no-referrer"
              style={{
                opacity: layerState.activeSlot === 'A' ? 1 : 0,
                transition: `opacity ${crossfadeDuration} ease-in-out`,
              }}
              className="absolute inset-0 w-full h-full object-contain mix-blend-multiply pointer-events-none"
            />
            <img
              src={layerState.slotB}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              style={{
                opacity: layerState.activeSlot === 'B' ? 1 : 0,
                transition: `opacity ${crossfadeDuration} ease-in-out`,
              }}
              className="absolute inset-0 w-full h-full object-contain mix-blend-multiply pointer-events-none"
            />
          </div>
        </div>
      ) : (
        <svg
          viewBox="0 0 220 220"
          className={`w-full h-full overflow-visible ${behaviorAnim.className}`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Soft stage shadow beneath Mithu */}
          <ellipse cx="110" cy="204" rx="52" ry="9" fill={outline} fillOpacity="0.12" />

          {/* Tail feathers */}
          <path
            d="M84 176 L72 206 C76 210, 88 208, 94 198 L100 180 Z"
            fill={body}
            stroke={outline}
            strokeWidth="5"
            strokeLinejoin="round"
          />
          <path
            d="M100 180 L96 210 C102 213, 114 210, 116 198 L114 180 Z"
            fill={saffron}
            stroke={outline}
            strokeWidth="5"
            strokeLinejoin="round"
          />

          {/* Feet */}
          <path
            d="M88 188 L84 199 M88 192 L95 198 M124 188 L120 199 M124 192 L131 198"
            stroke={saffron}
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <path
            d="M88 188 L84 199 M124 188 L120 199"
            stroke={outline}
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Main plump body */}
          <path
            d="M66 138 C62 170, 78 192, 110 192 C142 192, 158 170, 154 138 C151 114, 138 102, 110 102 C82 102, 69 114, 66 138 Z"
            fill={body}
            stroke={outline}
            strokeWidth="5.5"
            strokeLinejoin="round"
          />

          {/* Soft mint belly */}
          <ellipse
            cx="110"
            cy="152"
            rx="29"
            ry="32"
            fill={belly}
            stroke={outline}
            strokeWidth="4"
          />

          {/* Left wing (waves in wave state) */}
          <g className={state === MASCOT_STATES.WAVE ? 'mithu-anim-wave-wing' : ''}>
            <path
              d={
                state === MASCOT_STATES.WAVE
                  ? 'M68 134 C42 118, 32 92, 46 84 C58 78, 70 102, 74 126 Z'
                  : 'M68 124 C50 134, 48 164, 64 172 C74 176, 78 156, 74 132 Z'
              }
              fill={body}
              stroke={outline}
              strokeWidth="5"
              strokeLinejoin="round"
            />
            {state === MASCOT_STATES.WAVE && (
              <path
                d="M46 94 L54 102"
                stroke={saffron}
                strokeWidth="4"
                strokeLinecap="round"
              />
            )}
          </g>

          {/* Right wing (points toward sentence in point state) */}
          <g className={state === MASCOT_STATES.POINT ? 'mithu-anim-point-wing' : ''}>
            <path
              d={
                state === MASCOT_STATES.POINT
                  ? 'M152 132 C170 144, 172 178, 152 196 C142 204, 136 184, 144 156 Z'
                  : 'M152 124 C170 134, 172 164, 156 172 C146 176, 142 156, 146 132 Z'
              }
              fill={body}
              stroke={outline}
              strokeWidth="5"
              strokeLinejoin="round"
            />
          </g>

          {/* Saffron crest feathers */}
          <path
            d="M94 42 C84 20, 102 14, 110 34 C118 12, 136 18, 126 42 Z"
            fill={saffron}
            stroke={outline}
            strokeWidth="5"
            strokeLinejoin="round"
          />

          {/* Big rounded head */}
          <circle
            cx="110"
            cy="84"
            r="48"
            fill={body}
            stroke={outline}
            strokeWidth="5.5"
          />

          {/* Soft mint cheek patches */}
          <ellipse cx="78" cy="96" rx="14" ry="12" fill={belly} />
          <ellipse cx="142" cy="96" rx="14" ry="12" fill={belly} />

          {/* Rose-ringed parakeet signature collar */}
          <path
            d="M72 114 Q110 132 148 114"
            stroke={beak}
            strokeWidth="6.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M78 120 Q110 136 142 120"
            stroke={saffron}
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />

          {/* Rosy blush */}
          <ellipse cx="76" cy="99" rx="7.5" ry="4.5" fill={blush} />
          <ellipse cx="144" cy="99" rx="7.5" ry="4.5" fill={blush} />

          {/* Big expressive eyes */}
          {state === MASCOT_STATES.SLEEPY ? (
            <g>
              <path
                d="M76 80 Q86 88 96 80"
                stroke={outline}
                strokeWidth="4.5"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M124 80 Q134 88 144 80"
                stroke={outline}
                strokeWidth="4.5"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          ) : state === MASCOT_STATES.HAPPY || state === MASCOT_STATES.CELEBRATE ? (
            <g>
              {/* Joyful curved eyes */}
              <path
                d="M76 82 Q86 70 96 82"
                stroke={outline}
                strokeWidth="5"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M124 82 Q134 70 144 82"
                stroke={outline}
                strokeWidth="5"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          ) : (
            <g className={state === MASCOT_STATES.IDLE ? 'mithu-anim-blink' : ''}>
              {/* Left eye */}
              <circle cx="86" cy="80" r="13.5" fill="#FFFFFF" stroke={outline} strokeWidth="4.5" />
              <circle
                cx={state === MASCOT_STATES.THINKING ? '89' : '87'}
                cy={state === MASCOT_STATES.THINKING ? '77' : '80'}
                r="6.5"
                fill={outline}
              />
              <circle cx="89.5" cy="76.5" r="2.3" fill="#FFFFFF" />

              {/* Right eye */}
              <circle cx="134" cy="80" r="13.5" fill="#FFFFFF" stroke={outline} strokeWidth="4.5" />
              <circle
                cx={state === MASCOT_STATES.THINKING ? '137' : '133'}
                cy={state === MASCOT_STATES.THINKING ? '77' : '80'}
                r="6.5"
                fill={outline}
              />
              <circle cx="135.5" cy="76.5" r="2.3" fill="#FFFFFF" />

              {/* Gentle empathetic eyebrows for retry */}
              {state === MASCOT_STATES.RETRY && (
                <>
                  <path
                    d="M74 63 Q86 60 95 65"
                    stroke={outline}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M125 65 Q134 60 146 63"
                    stroke={outline}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </>
              )}
            </g>
          )}

          {/* Beak assembly driven by mouthOpen (0 - 100) */}
          <g transform="translate(110, 94)">
            {/* Mouth interior when talking */}
            {mouthGap > 1 && (
              <ellipse
                cx="0"
                cy={5 + mouthGap * 0.35}
                rx="9"
                ry={3 + mouthGap * 0.65}
                fill={outline}
              />
            )}

            {/* Lower mandible */}
            <g transform={`rotate(${lowerJawAngle} 0 4)`}>
              <path
                d={`M-11 ${4 + mouthGap * 0.45} Q0 ${18 + mouthGap * 0.55} 11 ${4 + mouthGap * 0.45} Z`}
                fill={saffron}
                stroke={outline}
                strokeWidth="4.2"
                strokeLinejoin="round"
              />
            </g>

            {/* Upper curved parrot beak */}
            <g transform={`rotate(${upperJawAngle} 0 -4)`}>
              <path
                d="M-14 -3 C-12 -16, 12 -16, 14 -3 C14 5, 5 11, 0 13 C-5 11, -14 5, -14 -3 Z"
                fill={beak}
                stroke={outline}
                strokeWidth="4.5"
                strokeLinejoin="round"
              />
              {/* Beak shine highlight */}
              <path
                d="M-6 -8 Q0 -11 5 -7"
                stroke="#FFFFFF"
                strokeOpacity="0.55"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </g>
          </g>
        </svg>
      )}
    </div>
  );
};
