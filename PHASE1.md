# Bola English • development handoff

Base main 8e6e1e7. Review on mithu-v2 only. Keep production unchanged.

## Audit and plan

Inventory covered 68 tracked files, the Vite/Tailwind configuration, Bun lock, three JSON language packs, command registries, 30 curriculum activities across three levels, storage, onboarding, speech, icons and mascot assets. This was a structural review with targeted code reading. No full line-by-line or dependency security audit was performed. The language packs include translations pending owner review and audio references without corresponding recordings. Eleven mascot PNG states also appear under assets/aistudio. No GLB was present.

The original 106 KB App combined onboarding, speech, commands and lessons. The matcher searched unused tokens anywhere and ignored extra words. A single edit could also equate different words. Baseline TypeScript passed. Under pnpm the baseline build failed on unresolved workbox-window. Plan followed — isolate the new session, harden matching, reuse lesson data and fallback art, then check the build, state machine and browser rendering.

## Stabilization on mithu-v2

- Studio is the default route. The original controller remains at /?classic with its own onboarding, storage, commands and diagnostics. The new profile applies to Studio only. Classic shares the stricter matcher. No paid service, cloud profile or generative teaching provider was introduced.
- Select मराठी, हिंदी or English by tap or text, or start voice with an adult or guardian present. The first recognition request defaults to English. Studio requests mr-IN, hi-IN or en-IN for subsequent onboarding turns and en-IN for English exercises. The native hint is spoken when a matching browser voice is listed. Otherwise the English caption is spoken alongside translated text. An empty voice list can occur while browser voices load. Replay tries again. A language rejection triggers one English input fallback. A browser can ignore a locale or report a generic error. The status distinguishes requesting from started capture. Settings can force English input. Typed replies work without a microphone. Code switching is limited to scripted patterns, including native confirmations and placement terms.
- src/studio/voice.ts sequences synthesis, a 400 ms gap, recognition, processing and feedback. It cancels timers and stale callbacks on interruption, retries silence once and stops on course completion. browser.ts owns platform calls. There is no acoustic echo cancellation guarantee. Whole-utterance captions and timed jaw movement remain approximate.
- src/studio/progress.ts stores a versioned, anonymous device ID, update timestamp, selected language, onboarding cursor, placement, warm-up state, completed IDs, level badges, daily stars and current local-day lesson IDs at bola.studio.v1. Current level and next lesson derive from ordered IDs. No nickname, raw onboarding replies, audio, transcripts or consent are persisted by Studio. Voice consent resets on reload. Browser speech services may process speech remotely. The guardian checkbox is self-attestation. Use supervised testing. Settings can erase the Studio profile.
- Progress belongs to one browser origin and one local profile. Switching preview domains, clearing site data or private browsing may lose access. Studio pauses and requests a reload when another tab changes or erases progress. A snapshot check also rejects stale writes. Simultaneous localStorage writes are not transactional. Use one active tab. The prior daily-only counters lack lesson IDs and are not imported. Invalid profiles fall back to onboarding. Failed writes show a session-only warning. Future curriculum changes will require schema migration.
- teacher.ts and onboarding.ts handle six optional onboarding prompts, self-selected starting level and scripted feedback. Beginner starts with a conversation requiring a reply. Higher placement starts with a short uncredited warm-up. Each of three published levels has ten activities. Only the current ID receives credit. Daily stars require five unique completions in a local day. Level completion awards a speaker badge and advances only to available content. Placement never awards skipped badges. Advanced ends in a saved completion screen. Levels 4–9 are unavailable.
- src/engine/matcher.ts checks ordered normalized transcripts and approved curriculum alternatives. Extra words, changed negation and unapproved reordering fail. Feedback highlights a phrase, word order, extra words or polarity. This scripted check cannot grade pronunciation or understand arbitrary paraphrases. Native copy and approved variants still need educator review.
- Studio.tsx and studio.css add language choices, progress details, readable translations, consent and storage feedback. bird.ts limits render frequency and pixel size, skips hidden frames and repeated static reduced-motion renders. Context loss disposes the renderer and switches to existing PNGs. Curious uses thinking artwork. All referenced fallback files exist. This is a procedural prototype.

## PR #1 follow-up

- A language answer that names multiple options or rejects a language prompts a new choice. For lessons with a matching voice, translation and retry guidance play before the English target. A single cancellable speech turn covers both parts. English remains the exercise recognition language. Localized hints distinguish extra words, negation and word order. Studio stores no failed transcript in the saved profile.
- Permission startup has a 30-second deadline. The 15-second silence window begins only after recognition starts. A closed request does not replay the question automatically. If the browser still reports active synthesis, the microphone stays closed until the learner retries. Actual device permission recovery and acoustic echo remain manual checks.
- With reduced motion, the renderer wakes on pose, preference or visibility changes. It no longer schedules a continuous frame loop while still. The PNG fallback remains available on low-memory devices and after context loss.
- Nine additional tests cover ambiguous choices, stale saves, translated feedback, slow and expired microphone requests, permission recovery, residual synthesis, bilingual cancellation and early recognition termination. See QA.md for the Android Chrome and desktop Chrome matrix.

## Reproduce

Use Node 24.24.0 and pnpm 11.25.0. package.json pins the manager and Workbox Window 7.4.1. pnpm-lock.yaml is the sole lockfile. The stale Bun lock was retired. pnpm-workspace.yaml explicitly disables install scripts for @google/genai, esbuild and protobufjs after the first preview flagged unreviewed dependency scripts. No API credentials are needed.

1. Run `pnpm install --frozen-lockfile`.
2. Run `pnpm run lint`, `pnpm test` and `pnpm run build`.
3. Run `pnpm preview --host 127.0.0.1`. Use the HTTPS preview on phones.

The frozen install passed. TypeScript exited 0. All 39 tests in tests/practice.mjs passed with no failures, cancellations or skips. Vite 8.4.4 built 1,697 modules and generated the service worker with 24 precache entries (9,319.63 KiB).

Headless Chrome exercised the production build at mobile and desktop sizes with simulated speech APIs and reduced motion. It switched from English to Marathi prompts and back to English practice, paused with the mock microphone released, restored Good night with its Marathi translation and fresh consent, and loaded the wave PNG after simulated WebGL context loss. Removing progress in a second tab triggered the reload safeguard in the first tab. No platform microphone was used.

See [the manual checklist](QA.md) before release. Real Android and desktop microphones, actual Marathi and Hindi voice availability, noise and echo, native permission prompts, low-end GPU behavior, offline installation, upgrades and the complete classic regression suite remain unverified.

## Next phase

Commission a glTF 2.0 binary under 2 MB with Y up, forward +Z, ground origin, under 25k triangles, one 1024px atlas and separate head, jaw, wing and foot bones. Supply blinkLeft, blinkRight, smile and beakOpen morphs plus idle, wave, talking, listening, thinking, point, happy, celebrate, retry and curious clips. Blend to idle over 200 ms. Validate on low-end Android before replacing PNGs.

Prioritize real-device speech and consent testing, then extract classic flows into shared services. Add a server-only asynchronous provider with cancellation, validated replies and cost limits. Keep keys outside browser code. Extend the curriculum to nine levels after placement validation, add a persistent mistake and vocabulary review queue, and synchronize only consented profile fields with authenticated storage.