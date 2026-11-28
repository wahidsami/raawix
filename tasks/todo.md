# Mission 05.6 — Voice Interaction Reliability & Inclusive Speech Output Plan

## Workstream Overview

- [x] **1. Workstream C — Keyboard Event Conflict Remediation**
  - [x] Audit `handleKeyDown` in `apps/widget/src/core/reader-mode.ts`
  - [x] Update event target resolution using candidate array `[composedPath[0], e.target, document.activeElement]` to pierce Shadow DOM retargeting cleanly
  - [x] Ensure any `INPUT`, `TEXTAREA`, `SELECT`, `OPTION`, `isContentEditable`, or target inside `#raawi-voice-assistant-dialog` / `#raawi-voice-text-form` / `#raawi-accessibility-panel` / `#raawi-form-assistant` is NEVER intercepted for navigation shortcuts (`h`, `k`, `d`, `r`, `n`, `p`, arrows, etc.)
  - [x] Write targeted unit tests to verify typing 'H', 'K', 'D', Arrows in `#raawi-voice-text-input` does not trigger navigation or prevent default

- [x] **2. Workstream D — Independent Persistent Spoken Feedback Setting**
  - [x] Add `spokenFeedbackEnabled: boolean` (default: `true`) to `WidgetSettings` and `DEFAULT_SETTINGS` in `apps/widget/src/core/types.ts`
  - [x] Ensure persistence via `StateManager` in `apps/widget/src/core/state.ts`
  - [x] Connect `SpeechReader` in `apps/widget/src/core/speech-reader.ts` to `spokenFeedbackEnabled`:
    - When `false`, `speak()`, `readPage()`, and `playCurrentSegment()` suppress speech synthesis output, immediately invoking `onEnd` callback so UI transitions complete seamlessly
    - When toggled from `true` to `false`, immediately cancel active speech and clear the queue
  - [x] Add bilingual translations in `apps/widget/src/core/i18n.ts` for Spoken Feedback
  - [x] Add speaker icon toggle button to the top bar of widget panel (`apps/widget/src/components/panel.ts`)
  - [x] Add Spoken Feedback toggle switch in Accessibility Tools panel / Reading tab
  - [x] Add Spoken Feedback toggle control inside Voice Assistant dialog (`apps/widget/src/components/voice-assistant.ts`)

- [x] **3. Workstream A & B — Push-to-Talk Reliability & Command Routing**
  - [x] Reset `lastTranscript` and `lastInterimTranscript` in `handleTalkStart()` to avoid stale transcript races
  - [x] Remove destructive echo cancellation for explicit Push-to-Talk user speech: in PTT, speech is recorded only when the user is holding the button and Raawi is silent (Mode 1 safe half-duplex)
  - [x] Refine `handleTalkEnd()`: properly wait for `isFinal` recognition result, or fallback to interim result after debounce, transitioning cleanly: `READY -> LISTENING -> TRANSCRIBING -> PROCESSING -> RESPONDING -> READY`
  - [x] Ensure deterministic commands ("Read the page", "Read headings", "Next heading", "Previous heading", "Increase text", "Decrease text", "Stop reading") execute correctly
  - [x] Ensure natural language questions cleanly route to `ConversationalEngine.handleQuery()` and the answer is announced and displayed (and spoken via TTS if Spoken Feedback is enabled)
  - [x] Ensure microphone shuts down immediately upon button release, blur, tab hide, escape, or error

- [x] **4. Workstream E — Voice Assistant Interface Cleanup**
  - [x] Remove misleading "Continuous Voice Commands" label in favor of clear Push-to-Talk guidance ("Available Voice Commands" / "أوامر المساعد الصوتي المتاحة")
  - [x] Remove confusing duplicate "Pause Microphone" button in the active UI while maintaining backward compatibility (`raawi-sr-only`)
  - [x] Ensure Hold-to-Talk walkie-talkie button, Spoken Feedback toggle, text input form, and transcript/response cards are prominently and accessibly presented

- [x] **5. Verification & Regression Testing**
  - [x] Create dedicated test suite `apps/widget/test/mission-05-6.test.ts`: 11/11 tests pass (100%)
  - [x] Run full 28 widget test suite to confirm 100% pass rate: 428/428 tests pass (100%)
  - [x] Build production widget bundle (`pnpm --filter @raawi-x/widget build`): 485.10 kB
  - [x] Synchronize `widget.iife.js` to `demo-sites/good-dom/` and `demo-sites/bad-dom/`
  - [x] Verify identical SHA-256 hashes across all bundles: `CBCB5C80E91F9273DE6652BBE0AA04DA1B039481CA2F626B4C9E1A0193D90A3C`
  - [x] Run browser-level Playwright acceptance tests against Good DOM (`tests/browser-acceptance-05-6.mjs`): 10/10 tests pass (100%)

## Review & Verification Summary
- All 5 Workstreams fully implemented, verified, and passing across unit tests and end-to-end browser tests.
- Staging and production constraints strictly preserved: no remote VPS access, no Coolify, no production DB mutations.
