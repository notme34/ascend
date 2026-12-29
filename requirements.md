# ASCEND Requirements

## Product baseline

ASCEND is one Android-first, offline-first personal development application for a single user. Core records remain usable without an account or network connection. The current implementation uses local device persistence and keeps cross-module behaviour explicit.

## First vertical slice

- Home shows today's progress, routines, tasks, Time Credits, XP, and a weekly snapshot.
- Daily Life supports quick completion, excusing, context selection, and a seven-day calendar strip.
- Missions supports task completion, priorities, tags, and quick capture.
- Focus supports a local study timer and earned-time display.
- More exposes Learning, Reading, Fitness, Nutrition, Finance, Insights, Assistant, and Settings entry points.
- Completing a routine or task can award XP and Time Credits through the shared reward ledger rules; duplicate taps must not duplicate the visible award.
- No core flow depends on a server, login, or AI model.
- Language must be supportive and non-punitive: missed days are data, not moral failure.

## Non-goals for this slice

- No cloud account or social features.
- No medical diagnosis, calorie-deficit targets, food-to-exercise debt, or forced app blocking.
- No direct reuse of GPL/AGPL repository source code.
- No claim that Android app restriction works on every device.

## Later modules

The app must leave clear entry points and domain boundaries for learning, reading, fitness, nutrition, finance, insights, assistant, backup, and settings. Their detailed persistence and rule engines will be added behind the same shared local store and event-oriented interfaces.
