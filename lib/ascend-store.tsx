import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  addMission as addMissionState,
  addRoutine as addRoutineState,
  cloneInitial,
  completeRoutine as completeRoutineState,
  excuseRoutine as excuseRoutineState,
  initialState,
  recordModuleEvent as recordModuleEventState,
  setContext as setContextState,
  toggleMission as toggleMissionState,
  type ContextKey,
  type Mission,
  type PersistedState,
  type RewardEvent,
  type Routine,
  type RoutineStatus,
} from "./ascend-domain";

export type { ContextKey, Mission, PersistedState, RewardEvent, Routine, RoutineStatus } from "./ascend-domain";

type AscendContextValue = PersistedState & {
  hydrated: boolean;
  completeRoutine: (id: string) => void;
  excuseRoutine: (id: string) => void;
  toggleMission: (id: string) => void;
  addMission: (title: string) => void;
  addRoutine: (title: string, time?: string, category?: string) => void;
  setContext: (context: ContextKey) => void;
  recordModuleEvent: (kind: keyof PersistedState["moduleStats"], amount: number, label: string) => void;
};

const STORAGE_KEY = "ascend.local.v1";

export function AscendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedState>(cloneInitial);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        try {
          const saved = JSON.parse(raw) as Partial<PersistedState>;
          setState({ ...cloneInitial(), ...saved, moduleStats: { ...initialState.moduleStats, ...(saved.moduleStats ?? {}) } });
        } catch {
          // Keep safe local defaults if a previous export is malformed.
        }
      })
      .finally(() => setHydrated(true));
  }, []);

  useEffect(() => {
    if (hydrated) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [hydrated, state]);

  const value = useMemo<AscendContextValue>(() => ({
    ...state,
    hydrated,
    completeRoutine: (id) => setState((current) => completeRoutineState(current, id)),
    excuseRoutine: (id) => setState((current) => excuseRoutineState(current, id)),
    toggleMission: (id) => setState((current) => toggleMissionState(current, id)),
    addMission: (title) => setState((current) => addMissionState(current, title)),
    addRoutine: (title, time, category) => setState((current) => addRoutineState(current, title, time, category)),
    setContext: (context) => setState((current) => setContextState(current, context)),
    recordModuleEvent: (kind, amount, label) => setState((current) => recordModuleEventState(current, kind, amount, label)),
  }), [hydrated, state]);

  return <AscendContext.Provider value={value}>{children}</AscendContext.Provider>;
}

const AscendContext = createContext<AscendContextValue | null>(null);

export function useAscend() {
  const value = useContext(AscendContext);
  if (!value) throw new Error("useAscend must be used inside AscendProvider");
  return value;
}
