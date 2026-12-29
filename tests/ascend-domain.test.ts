import { describe, expect, it } from "vitest";
import {
  addMission,
  addRoutine,
  cloneInitial,
  completeRoutine,
  excuseRoutine,
  initialFocusTimer,
  recordModuleEvent,
  resetFocusTimer,
  setContext,
  tickFocusTimer,
  toggleFocusTimer,
  toggleMission,
} from "../lib/ascend-domain";

describe("ASCEND domain behavior", () => {
  it("completes a routine and awards XP/credits only once", () => {
    const state = cloneInitial();
    const completed = completeRoutine(state, "space");
    expect(completed.routines.find((item) => item.id === "space")?.status).toBe("done");
    expect(completed.xp).toBe(state.xp + 20);
    expect(completed.credits).toBe(state.credits + 5);
    expect(completeRoutine(completed, "space")).toEqual(completed);
  });

  it("can excuse a routine without awarding completion rewards", () => {
    const state = cloneInitial();
    const next = excuseRoutine(state, "learn");
    expect(next.routines.find((item) => item.id === "learn")?.status).toBe("excused");
    expect(next.xp).toBe(state.xp);
    expect(next.credits).toBe(state.credits);
  });

  it("changes context and supports adding a mission", () => {
    const state = setContext(cloneInitial(), "travel");
    const next = addMission(state, "Pack charger", "test-mission");
    expect(next.context).toBe("travel");
    expect(next.missions[0]).toMatchObject({ id: "test-mission", title: "Pack charger", done: false, tag: "Inbox" });
  });

  it("adds a routine without changing existing progress", () => {
    const state = cloneInitial();
    const next = addRoutine(state, "Drink water", "11:00", "Personal", "routine-test");
    expect(next.routines).toHaveLength(state.routines.length + 1);
    expect(next.routines.at(-1)).toMatchObject({ id: "routine-test", title: "Drink water", time: "11:00", category: "Personal", status: "pending" });
    expect(next.xp).toBe(state.xp);
  });

  it("toggles a mission and keeps its reward idempotent", () => {
    const state = cloneInitial();
    const done = toggleMission(state, "m1");
    expect(done.missions.find((item) => item.id === "m1")?.done).toBe(true);
    expect(done.xp).toBe(state.xp + 30);
    expect(done.rewardEvents.filter((item) => item.key === "mission:m1:done")).toHaveLength(1);
    const undone = toggleMission(done, "m1");
    const redone = toggleMission(undone, "m1");
    expect(redone.xp).toBe(done.xp);
    expect(redone.rewardEvents.filter((item) => item.key === "mission:m1:done")).toHaveLength(1);
  });

  it("persists module counters and module rewards", () => {
    const state = cloneInitial();
    const next = recordModuleEvent(state, "pagesRead", 12, "Reading session", "reading-session-1");
    expect(next.moduleStats.pagesRead).toBe(12);
    expect(next.rewardEvents.some((item) => item.key === "module:reading-session-1")).toBe(true);
    const repeated = recordModuleEvent(next, "pagesRead", 12, "Reading session", "reading-session-1");
    expect(repeated.moduleStats.pagesRead).toBe(24);
    expect(repeated.rewardEvents.filter((item) => item.key === "module:reading-session-1")).toHaveLength(1);
  });

  it("starts, ticks, pauses at zero, and resets the focus timer", () => {
    const initial = initialFocusTimer();
    expect(initial).toEqual({ seconds: 1500, running: false });
    const running = toggleFocusTimer(initial);
    expect(running.running).toBe(true);
    expect(tickFocusTimer(running)).toEqual({ seconds: 1499, running: true });
    expect(tickFocusTimer({ seconds: 1, running: true })).toEqual({ seconds: 0, running: false });
    expect(resetFocusTimer()).toEqual(initial);
  });
});
