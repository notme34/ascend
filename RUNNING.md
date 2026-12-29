# Running ASCEND

ASCEND is an Expo/React Native TypeScript app. The ZIP intentionally excludes generated dependencies and build output so it stays portable and small.

## Install and run

```bash
cd ascend
pnpm install --frozen-lockfile
pnpm dev
```

For a web preview only:

```bash
pnpm dev:metro
```

For Android with Expo:

```bash
pnpm android
```

## Working features

- Home progress, routine completion, mission counts, XP, Time Credits, and weekly snapshot.
- Daily context selection, routine completion/excusing, routine creation, seven-day strip, and local day review.
- Missions quick capture, completion, persistent rewards, and All/Open/Done filtering.
- Focus timer with start, pause, reset, focus queue, and persisted ASCEND records.
- Learning, Reading, Fitness, Nutrition, Finance, Insights, Assistant, and Settings entry points with local module actions and counters.
- Offline persistence through AsyncStorage; no login, server, or AI model is required for the core flows.

## SQLite storage on Android and iOS

Run this once before building, so Expo picks the version that matches the SDK and updates the lock file:

```bash
npx expo install expo-sqlite
```

`lib/ascend-store.native.tsx` stores records in SQLite (`lib/core`). The web preview still uses AsyncStorage.
On first launch, records saved by the earlier version are copied across once. The originals are not changed.

Core tests (no Android needed): `pnpm test:core`

Changes in behaviour on Android and iOS:

- Routines start fresh each day.
- A new install has the four starter routines, with no sample points or missions.
- Unticking a mission takes its reward back.
- At most 120 Time Credits can be earned from routines and missions in one day.
