# Upstream contribution candidates

Built 2026-12-09 from the pnpm patches in masareef-app (20) and rafiq (13). Every patch is a fix already
written and run in production. Nothing here is opened upstream. Existing drafts with PR bodies:
`React Native/masareef/masareef-app/docs/UPSTREAM.md` (items 2, 3, 5, 6, 8, 9).

Status checked 2026-12-09 against npm latest and `gh search`. "Open on main" means the upstream default
branch still has the old code (verified only where noted).

## Ranked

| # | Package | Upstream | Bug / fix | Evidence | Upstream state | Contribution |
|---|---|---|---|---|---|---|
| 1 | `@posthog/core` 1.69.6 (latest 1.72.0) | PostHog/posthog-js | `logFlushError` console.errors every network failure on flush; RN raises a LogBox and trackers report it. One-line guard `!isPostHogFetchNetworkError(err)` | masareef-app/patches/@posthog__core@1.69.6.patch | Still open on main (`packages/core/src/posthog-core-stateless.ts` line 193 logs unconditionally). No issue found | PR, 1 line + test. Best first PR |
| 2 | `expo-modules-autolinking` 58.1.0 (latest) | expo/expo | Apple `moduleScanner` hard-codes `timeout: 5000`; a loaded Mac fails the build with modules missing | masareef-app/patches/expo-modules-autolinking@58.1.0.patch | Still 5000 in the latest release; no issue found | PR: raise default, add `EXPO_MODULE_SCAN_TIMEOUT_MS` override. 2 lines |
| 3 | `@expo/config-plugins` 58.0.14 (latest) | expo/expo | `android/Package.js` passes a Windows absolute path to `globSync`; backslashes read as escapes, prebuild spins 14+ min | masareef-app/patches/@expo__config-plugins@58.0.14.patch | No issue found; unpatched in latest | PR: relative pattern + `cwd`. 1 hunk |
| 4 | `expo-quick-actions` 6.0.2 (latest) | EvanBacon/expo-quick-actions | `ActionObject` has no no-arg ctor, so Expo falls to UnsafeAllocator; `Cannot cast 'ReadableNativeMap'` on some ROMs. Default every field | masareef-app/patches/expo-quick-actions@6.0.2.patch, UPSTREAM.md item 3 | Repo active; open PRs #64, #67, #68 touch other bugs, none this one | PR, Kotlin defaults only. Comment on #61/#67 with SDK 58 verification too |
| 5 | `react-native-cloud-storage` 3.3.0 (latest) | kuatsu/react-native-cloud-storage | `NSMetadataQuery` started on an OperationQueue worker with no run loop: SIGSEGV in `gather()`. Fix runs start/stop on main, lock-guards result, throws instead of force-unwrap | masareef-app/patches/react-native-cloud-storage@3.3.0.patch | Issue #109 (same crash) closed stale, maintainer "could not reproduce". Fix not upstream | PR that links #109, with the run-loop explanation from Apple docs |
| 6 | `expo-splash-screen` 58.0.15 (latest) | expo/expo | Android 12-13: splash exit listener makes the system transfer a surface it may have released: NPE in `syncTransferSplashscreenViewTransaction`, no app frame. Patch skips the listener | rafiq/patches/expo-splash-screen@58.0.15.patch | No issue found; unpatched in latest | Issue with Play stack, then PR |
| 7 | `expo-background-task` 58.0.14 (latest) | expo/expo | `registerTask`/`unregisterTask` use `runBlocking` on the caller; cold start on main opens WorkManager's Room DB there, 9 s main stall | rafiq/patches/expo-background-task@58.0.14.patch | No issue found; unpatched in latest | PR: single-thread executor keeps order |
| 8 | `expo-location` 58.0.24 (latest) | expo/expo | `watchDeviceHeading` passes on COARSE grant, then GPS provider throws SecurityException, compass dead. Use network provider on coarse | rafiq/patches/expo-location@58.0.24.patch | No issue found | PR, small Kotlin hunk |
| 9 | `expo-modules-core` 58.2.1 | expo/expo | Cyclic/over-deep argument aborts the process (Scudo OOM / stack overflow); PersistentFileLog reads an oversized file (81 MB alloc, OOM) | masareef-app/patches/expo-modules-core@58.2.0.patch, UPSTREAM.md 2/2b | Not upstream (58.2.1 is latest) | Two PRs, each with a test (C++ cycle test; log cap test) |
| 10 | `expo-localization` 58.0.5 | expo/expo | Unset `supportsRTL`/`forcesRTL` writes default and resets runtime `forceRTL` for Arabic users | rafiq/patches/expo-localization@58.0.5.patch | Reported as expo/expo#51008 (closed); 58.0.5 fixed part of it. Diff our remaining hunk against 58.0.5 first | Possibly a follow-up PR, or drop the patch |

## More, lower rank

| Package | Fix | Evidence | Note |
|---|---|---|---|
| `posthog-react-native` 5.0.0 (latest 5.1.0) | Xcode sourcemap script non-fatal; avoid literal `error:` | masareef-app/patches/posthog-react-native.patch | UPSTREAM.md 6; recheck against 5.1.0 |
| `deepmerge` 4.3.1 | Skip own `__proto__` key (GHSA-gcqx-w48m-w2h4 family) | masareef-app/patches/deepmerge@4.3.1.patch | Crowded: PRs #277, #286, #290 already open, advisory #285. Skip, or add a review comment |
| `@react-native/virtualized-lists` 0.88.1 | `ViewabilityHelper` required cell 0 measured; a list at `initialScrollIndex` never reports viewable | rafiq/patches/@react-native__virtualized-lists@0.88.1.patch | facebook/react-native, 18-line diff, needs a repro; check `main` first |
| `expo-notifications` 58.1.11 | Android 16 force-groups ungrouped notifications, second one arrives silent | rafiq/patches/expo-notifications@58.1.11.patch | 1k-line patch, only the group-alert hunk is upstreamable; issue with repro first |
| `expo-in-app-updates` 0.13.0 | Name the cause class when `SendIntentException` has a null message | rafiq/patches/expo-in-app-updates@0.13.0.patch | Tiny PR, low value |
| `react-native-android-widget` 0.26.0 (latest 0.26.1) | WorkManager enqueue off main, one batch REPLACE per update | rafiq/patches/react-native-android-widget@0.26.0.patch | Recheck on 0.26.1 |
| `@maplibre/maplibre-react-native` 11.5.2 | Lazy MapLibre init: eager `libmaplibre.so` load blocks main 16 s on cold start | masareef-app/patches/@maplibre__maplibre-react-native@11.5.2.patch | Needs a flag design; open an issue first |
| `expo-updates` 58.0.23 | No per-asset log line (~1,700 lines per cold launch, ~300 ms); counter failure must not crash startup | masareef-app/patches/expo-updates@58.0.23.patch | UPSTREAM.md 12, not drafted |
| `expo-app-metrics` 58.1.0 | Consent read off main (BackgroundAnr in `SharedPreferences` load) | masareef-app/patches/expo-app-metrics@58.1.0.patch | Small PR |
| `react-native-reanimated` 4.8.0 (latest 4.8.1) | Two-level shallow equal in `useAnimatedStyle` avoids a spurious write and re-render | masareef-app/patches/react-native-reanimated@4.8.0.patch | Needs numbers; recheck on 4.8.1 |
| `expo-router` 58.0.33/34 | Memo `WrappedScreenComponent` | UPSTREAM.md 8 | Needs benchmark |
| `expo-share-intent` 9.0.0 | Android share-path hardening | UPSTREAM.md 10 | Partly shipped upstream |

Not upstreamable: `react-native-android-notification-listener` (2.4k-line app-shaped fork), `react-native-executorch`
telemetry removal, `eslint-plugin-react` rule edits (house style).

Other repos checked (movies-streaming-platform, social-media-downloader, masareef-server, nafis, khazna,
rn-crash-kit): no patches. Code-comment and expo-rn-lessons docs-PR sweeps were not done in this pass.

## Order of attack

1. PostHog one-liner (#1), then autolinking timeout (#2) and config-plugins glob (#3): three small merged PRs fast.
2. cloud-storage (#5) and quick-actions (#4): small repos, active maintainers.
3. expo/expo Android fixes (#6-#9): one PR per package, each with Play or PostHog evidence.
