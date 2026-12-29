export type RoutineStatus = "pending" | "done" | "excused";
export type ContextKey = "home" | "away" | "travel" | "rest";

export type Routine = {
  id: string;
  title: string;
  category: string;
  time: string;
  status: RoutineStatus;
  contextSensitive?: boolean;
};

export type Mission = {
  id: string;
  title: string;
  tag: string;
  priority: "high" | "medium" | "low";
  done: boolean;
};

export type RewardEvent = {
  key: string;
  label: string;
  xp: number;
  credits: number;
  at: string;
};

export type ModuleStats = {
  reviews: number;
  pagesRead: number;
  workouts: number;
  meals: number;
  expenses: number;
};

export type PersistedState = {
  routines: Routine[];
  missions: Mission[];
  context: ContextKey;
  xp: number;
  credits: number;
  rewardEvents: RewardEvent[];
  moduleStats: ModuleStats;
};

export const initialState: PersistedState = {
  context: "home",
  xp: 420,
  credits: 35,
  routines: [
    { id: "wake", title: "Morning reset", category: "Personal care", time: "07:30", status: "done" },
    { id: "space", title: "Reset your space", category: "Home", time: "09:00", status: "pending", contextSensitive: true },
    { id: "learn", title: "Focused learning block", category: "Learning", time: "18:00", status: "pending" },
    { id: "wind", title: "Prepare for tomorrow", category: "Evening", time: "21:30", status: "pending" },
  ],
  missions: [
    { id: "m1", title: "Read 12 pages of Atomic Habits", tag: "Learning", priority: "high", done: false },
    { id: "m2", title: "Book the dentist appointment", tag: "Life admin", priority: "medium", done: false },
    { id: "m3", title: "Put laundry away", tag: "Home", priority: "low", done: true },
  ],
  rewardEvents: [
    { key: "seed:morning", label: "Morning reset", xp: 20, credits: 5, at: new Date().toISOString() },
  ],
  moduleStats: { reviews: 0, pagesRead: 0, workouts: 0, meals: 0, expenses: 0 },
};

export const cloneInitial = (): PersistedState => JSON.parse(JSON.stringify(initialState)) as PersistedState;

const rewardFor = (key: string, label: string, xp: number, credits: number): RewardEvent => ({ key, label, xp, credits, at: new Date().toISOString() });

const awardOnce = (state: PersistedState, event: RewardEvent): PersistedState => {
  if (state.rewardEvents.some((item) => item.key === event.key)) return state;
  return { ...state, xp: state.xp + event.xp, credits: state.credits + event.credits, rewardEvents: [...state.rewardEvents, event] };
};

export const completeRoutine = (state: PersistedState, id: string): PersistedState => {
  const routine = state.routines.find((item) => item.id === id);
  if (!routine || routine.status === "done") return state;
  const next = { ...state, routines: state.routines.map((item) => item.id === id ? { ...item, status: "done" as const } : item) };
  return awardOnce(next, rewardFor(`routine:${id}:done`, routine.title, 20, 5));
};

export const excuseRoutine = (state: PersistedState, id: string): PersistedState => ({
  ...state,
  routines: state.routines.map((item) => item.id === id ? { ...item, status: "excused" as const } : item),
});

export const setContext = (state: PersistedState, context: ContextKey): PersistedState => ({ ...state, context });

export const toggleMission = (state: PersistedState, id: string): PersistedState => {
  const mission = state.missions.find((item) => item.id === id);
  if (!mission) return state;
  const done = !mission.done;
  const next = { ...state, missions: state.missions.map((item) => item.id === id ? { ...item, done } : item) };
  return done ? awardOnce(next, rewardFor(`mission:${id}:done`, mission.title, 30, 8)) : next;
};

export const addMission = (state: PersistedState, title: string, id = `m-${Date.now()}`): PersistedState => ({
  ...state,
  missions: [{ id, title, tag: "Inbox", priority: "medium", done: false }, ...state.missions],
});

export const addRoutine = (state: PersistedState, title: string, time = "12:00", category = "Personal", id = `r-${Date.now()}`): PersistedState => ({
  ...state,
  routines: [...state.routines, { id, title, category, time, status: "pending" as const }],
});

export const recordModuleEvent = (state: PersistedState, kind: keyof ModuleStats, amount: number, label: string, eventKey = `${kind}:${Date.now()}`): PersistedState => {
  const next = { ...state, moduleStats: { ...state.moduleStats, [kind]: state.moduleStats[kind] + amount } };
  return awardOnce(next, rewardFor(`module:${eventKey}`, label, 10, 2));
};

export type FocusTimer = { seconds: number; running: boolean };
export const FOCUS_DURATION_SECONDS = 25 * 60;
export const initialFocusTimer = (): FocusTimer => ({ seconds: FOCUS_DURATION_SECONDS, running: false });
export const toggleFocusTimer = (timer: FocusTimer): FocusTimer => ({ ...timer, running: !timer.running });
export const tickFocusTimer = (timer: FocusTimer): FocusTimer => ({ seconds: Math.max(0, timer.seconds - 1), running: timer.seconds > 1 ? timer.running : false });
export const resetFocusTimer = (): FocusTimer => initialFocusTimer();
