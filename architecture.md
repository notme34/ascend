# ASCEND Architecture and Design

## Architecture

ASCEND is a single Expo/React Native/TypeScript mobile application using the managed Mobile Dev starter. The current vertical slice uses a local `AscendProvider` backed by AsyncStorage, with domain-shaped records for routines and missions and an append-only-style reward event list for visible idempotent awards. The store is intentionally replaceable by Room/SQLite in a future native Android build without changing the screen contracts.

Navigation is a five-area shell: Home, Daily, Missions, Focus, and More. More routes into the remaining product domains. Screen components call store actions rather than mutating records directly. The next persistence migration should split the store into typed repository interfaces and a local database layer.

## Design direction

- **Design movement:** cinematic dark utility UI with restrained glassmorphism and a calm performance-dashboard feel.
- **Core principles:** calm over gamified noise; one-tap capture; high-contrast hierarchy; transparent progress.
- **Color philosophy:** near-black graphite creates focus, warm ivory preserves readability, and one electric lime accent signals forward motion without turning the product into a neon game.
- **Layout paradigm:** vertically staged command center with a strong top status block, horizontal date rail, and stacked action cards rather than a dense grid.
- **Signature elements:** lime progress arc, thin outlined cards with soft inner highlights, and small uppercase section labels.
- **Interaction philosophy:** direct manipulation, immediate feedback, reversible state changes, and no guilt language.
- **Animation:** short opacity/scale transitions only; avoid distracting loops. Completion may use a subtle accent flash.
- **Typography:** system sans for reliable offline rendering; large compact numeric headings, uppercase tracking for labels, sentence-case supportive actions.
- **Brand essence:** a private daily command center for building a more intentional life; focused, supportive, quietly ambitious.
- **Brand voice:** clear, warm, and practical. Example lines: “Small actions compound.” “Make today workable.”
- **Wordmark & logo:** ASCEND set as a compact all-caps wordmark with a rising chevron cut through the A; current build uses the supplied starter icon until a custom asset is approved.
- **Signature brand color:** electric lime `#C8F36B`.

## Data boundaries

- Daily Life owns routine templates, occurrences, context, and completion state.
- Missions owns tasks and task state.
- Rewards owns XP, Time Credits, and idempotent reward events.
- Focus consumes recorded credits but does not mint them.
- Future modules own their records and publish typed domain events into shared analytics/reward services.
