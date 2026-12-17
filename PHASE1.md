# Bola English • development handoff

Base main 8e6e1e7. Review on mithu-v2 only. Keep production unchanged.

## Audit and plan

Inventory covered 68 tracked files, the Vite/Tailwind configuration, Bun lock, three JSON language packs, command registries, 30 curriculum activities across three levels, storage, onboarding, speech, icons and mascot assets. This was a structural review with targeted code reading. No full line-by-line or dependency security audit was performed. The language packs include translations pending owner review and audio references without corresponding recordings. Eleven mascot PNG states also appear under assets/aistudio. No GLB was present.

The original 106 KB App combined onboarding, speech, commands and lessons. The matcher searched unused tokens anywhere and ignored extra words. A single edit could also equate different words. Baseline TypeScript passed. Under pnpm the baseline build failed on unresolved workbox-window. Plan followed — isolate the new session, harden matching, reuse lesson data and fallback art, then check the build, state machine and browser rendering.

## Changes

- src/App.tsx routes to Studio or the original experience preserved as src/AppClassic.tsx at /?classic. Classic retains its own onboarding, settings, diagnostics, commands and saved progress. The oversized controller remains technical debt. The new path has separate onboarding and counters.
- src/studio/Studio.tsx and studio.css own controls, consent, captions, pause on visibility loss and date-based local counts. The new path keeps replies and nickname in memory. It does not persist audio. Browser recognition may use remote processing. The adult or guardian checkbox is self-attestation only. Use supervised tests with fictitious details. Classic has its original privacy behavior.
- src/studio/voice.ts sequences speech, a 400 ms quiet interval, one recognition result, evaluation and the next utterance. Cancellation invalidates pending callbacks. browser.ts wraps browser speech APIs. Recognition uses en-IN. Explanations are text. Captions cover a whole utterance. Speech timing and microphone permission behavior vary by device.
- src/studio/teacher.ts uses a scripted provider, a limited feelings exchange and exact repeat practice. onboarding.ts holds six prompts, self-reported placement and future account/profile contracts. Occupation and age do not build a stored profile. No open-ended AI or diagnostic placement. src/engine/matcher.ts matches ordered normalized words and explicit variants. Strict matching can reject valid paraphrases. Scores measure transcript similarity only.
- src/studio/bird.ts builds an original procedural Three.js prototype with a moving head, eyelids, wings and jaw. Jaw motion is timed to speaking state, not the waveform. Low-memory devices, WebGL failures and context loss select PNGs. Reduced motion suppresses periodic movement.
- package.json adds Three.js, its types, workbox-window and test command. vite.config.ts keeps automatic production SW updates, disables the development SW and omits duplicate artwork from precaching. Offline voice is not guaranteed. Verify updates and stale clients on real devices.
- tests/practice.mjs covers ordered matching, confirmation, placement, turn sequencing, timeouts, stale callbacks, pause, denial and silence.

## Run and test

Use Node 24 and pnpm 11. Run `pnpm install --no-frozen-lockfile`, `pnpm run lint`, `pnpm test`, `pnpm build`, then `pnpm preview --host 127.0.0.1`. Open the localhost address. No paid services or API credentials required. The existing Bun lock predates these changes. Use pnpm for this review.

1. In a speech-enabled browser on localhost or HTTPS, confirm consent, start and allow microphone access. Verify captions, beak movement and listening only after speech. Answer Hindi, skip, adult, student, work, beginner. Confirm low-confidence results with yes or no.
2. Say “I feel good”, then repeat the target. Insert “not” and reverse words to check retry. Complete five to see a dance. Check replay, speed, pause while talking and while listening, resume and switching tabs. Verify the browser mic indicator stops.
3. Deny permission, interrupt the network and stay silent twice. Test typed answers and retry after granting access. Disable WebGL to check PNGs. Test reduced motion, keyboard navigation, classic lessons, installation and offline restart.

Build and type check passed locally. All 11 automated tests passed. Real-device audio, regional accents, echo, Android performance, permissions, installation, offline upgrades and full classic regression remain unverified.

## Next phase

Commission a glTF 2.0 binary under 2 MB with Y up, forward +Z, ground origin, under 25k triangles, one 1024px atlas and separate head, jaw, wing and foot bones. Supply blinkLeft, blinkRight, smile and beakOpen morphs plus idle, wave, talking, listening, thinking, point, happy, celebrate, retry and curious clips. Blend to idle over 200 ms. Validate on low-end Android before replacing PNGs.

Prioritize real-device speech and consent testing, then extract classic flows into shared services. Add a server-only asynchronous provider with cancellation, validated replies and cost limits. Keep keys outside browser code. Extend the curriculum to nine levels after placement validation, add a persistent mistake and vocabulary review queue, and synchronize only consented profile fields with authenticated storage.