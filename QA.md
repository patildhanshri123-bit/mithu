# Studio microphone QA • Android and desktop

**Physical runs pending.** Use an adult tester, fictitious details and the HTTPS preview for the PR head. Do not use production or real children's personal data. Browser services may process speech remotely. Keep this checklist free of names, recordings, transcripts and account details.

Record commit, OS build, browser version, device class, installed voices, connection, speaker or headset, pass/fail/unsupported and a short reproduction for each row. Repeat on an affordable Android phone with Chrome and desktop Chrome. Also check a browser without recognition. Leave a run pending until observed on hardware.

| Scenario | Android Chrome | Desktop Chrome |
| --- | --- | --- |
| Consent and input selection | Pending | Pending |
| Marathi and Hindi onboarding | Pending | Pending |
| English lessons and captions | Pending | Pending |
| Voice unavailable or locale rejected | Pending | Pending |
| Silence, denial and network loss | Pending | Pending |
| Replay, interruption and microphone release | Pending | Pending |
| Progress, reload and final completion | Pending | Pending |
| Accessibility, performance and PWA | Pending | Pending |

## Test procedure

1. Start in an empty browser profile. Confirm no recording indicator or permission prompt before consent. Choose each language by tapping or typing. Check that no microphone opens. Select Settings → Erase Studio progress between independent cases. This clears progress for the test origin.
2. Grant consent, press Start speaking and allow permission. Check that the browser's mic indicator stays off during speech. Answer Marathi, Hindi and English in separate runs. Compare spoken prompts with the English caption and local translation. In Marathi try “माझं नाव सई”, “प्रौढ”, “student”, “काम”, “मध्यम”. In Hindi try “मेरा नाम रीना”, “वयस्क”, “student”, “काम”, “शुरुआती”. Test mixed replies, a low-confidence confirmation, skip and typed answers. Confirm that lessons switch to English recognition. Record actual recognition results independently of the requested language label.
3. Check a device without a matching voice. Expect English audio and translated text. If the recognition service rejects a locale, verify one English fallback. If it silently uses the wrong language, try Settings → Use English microphone input, or type. With browser speech disabled, check text-only completion.
4. Use loudspeaker and then headphones. Listen for overlapping speech or echo accepted as an answer. Stay silent twice and verify one retry followed by a recoverable stop. Test noise, denied permission, offline recognition, reconnecting and permission restoration. Replay and retry without reloading.
5. Pause mid-speech, during the gap, during recognition and while processing. Rapidly replay, resume, switch tabs, lock the phone, open settings and end the session. Verify the system mic indicator clears and no late answer is credited. On return require explicit resume.
6. Choose Beginner. Reject an echo of “How are you?” and accept “I’m fine”. Confirm “goodnight” works on lesson two. Repeat the previous answer and check the count. Try an extra word, wrong order and dropped “not” in Intermediate. Complete five different lessons, reload and check daily star, language, current lesson and fresh consent. Recheck after local midnight.
7. Finish each level, inspect badges and verify only three levels exist. Finish Advanced and reload. Confirm no automatic recording or lesson restart. Check settings erasure and blocked storage. Progress is local to this origin. A different preview URL starts separately.
8. Test keyboard, 200% zoom, small portrait and landscape views, reduced motion, WebGL disabled and background battery use. Confirm captions stay legible and mascot artwork loads. Install the preview PWA, reopen offline, update and check the saved lesson. Offline speech is optional and browser-dependent.

## Hands-free confirmation run • physical tests pending

On desktop Chrome and Android Chrome, start once on a fresh disposable profile. Use the microphone only after consent. Choose English. If asked to confirm, say “yes” once. Try “yes, that's right” on a second run. If the transcript is wrong, say “no” and repeat the answer. Finish onboarding at Beginner. Record only the number of turns, unexpected confirmations, restarts and the last lesson ID.

- [ ] Without touching controls or typing, answer “I am fine” and repeat the next nine Beginner targets. Verify one speaker badge. Continue through two Intermediate targets. The next prompt should be “Can I pay by phone?” with twelve total completions.
- [ ] In a separate retry run, confirm an incorrect transcript. Confirm that it earns no credit. Repeat the same mistake and check that the teacher gives feedback instead of repeatedly requesting confirmation.
- [ ] If a lesson answer needs confirmation, say the corrected target directly. It should advance once. A stray “yes” must not earn credit or start another confirmation.

## PR #1 regression runs

- [ ] Delay the first microphone grant for 20 seconds. Confirm that Mithu does not replay while waiting. Leave the permission prompt unresolved for 30 seconds in a separate run and verify that capture stops. Grant access and retry without reloading.
- [ ] Try “Hindi or Marathi” and “not Hindi”. Confirm that no language is chosen on your behalf. Tap one language and finish onboarding.
- [ ] With a matching installed voice, listen for the translation followed by the English target. Interrupt during the translation. Confirm English playback and recording stay cancelled until resume. Repeat with no matching voice and verify English plus readable translated text.
- [ ] Say “night good” on Beginner lesson two, then “good night”. Check the translated word-order tip and exactly one completion.
- [ ] Open a second tab at the same preview URL. Complete a lesson in one tab. Confirm the other tab stops listening and offers to reload progress. Reset the disposable profile in one tab and check that the older tab cannot restore it.
- [ ] Turn reduced motion on and off while listening. Check for a still pose between state changes and normal animation after turning it off.

Block release for unprompted recording, unreleased capture, false credit, lost progress on the same origin with storage enabled, or an unrecoverable speech failure.