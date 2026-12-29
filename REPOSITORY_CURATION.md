# ASCEND Repository Curation

OpenAI recommended retaining these repositories as **reference-only**:

- **architecture-samples** — Apache-2.0; architecture and testing reference.
- **nowinandroid** — Apache-2.0; modular Android reference.
- **EventCalendar** — Apache-2.0; calendar comparison.
- **Open-notes** — GPL-3.0; reference only. **Do not reuse its code.**

The removed set is **HabitBuilder, Autasker, Planner, FocusFlow, Workeeper, GymTrack, StickyNotes, MicroMood, IdeaMemo, Compose-Rich-Editor, and AndroidTemplate**. These were removed because they overlap ASCEND, add repository footprint, have unsuitable or unconfirmed licenses, or are lower priority.

ASCEND is an **Expo/React Native** app. These repositories are not bundled as app dependencies.

**ZIP minimization:** Keep only files needed for the deliverable; exclude unnecessary repository history, build outputs, caches, and reference source trees.