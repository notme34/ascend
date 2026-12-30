/** Android and iOS store: SQLite. Web keeps ascend-store.tsx (AsyncStorage). Same interface. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { openDatabaseSync } from "expo-sqlite";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState, Text, View } from "react-native";
import { C } from "@/components/ascend-ui";
import { createBridge } from "./ascend-bridge";
import { cloneInitial, type ContextKey, type PersistedState } from "./ascend-domain";
import { systemClock } from "./core/core/dates";
import { fromExpo, type ExpoLikeDb } from "./core/core/db";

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

const LEGACY_KEY = "ascend.local.v1";
const AscendContext = createContext<AscendContextValue | null>(null);

const emptyState = (): PersistedState => ({ ...cloneInitial(), routines: [], missions: [], rewardEvents: [], xp: 0, credits: 0 });

async function openBridge() {
  const legacy = await AsyncStorage.getItem(LEGACY_KEY);
  const db = fromExpo(openDatabaseSync("ascend.db") as unknown as ExpoLikeDb);
  return createBridge({
    db,
    clock: systemClock,
    dayStartHour: 4,
    newId: () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  }, legacy);
}

export function AscendProvider({ children }: { children: ReactNode }) {
  const [bridge, setBridge] = useState<ReturnType<typeof createBridge> | null>(null);
  const [state, setState] = useState<PersistedState>(emptyState);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    openBridge()
      .then((opened) => { setState(opened.snapshot()); setBridge(() => opened); })
      .catch((error) => { console.error("ASCEND could not open its records", error); setFailed(true); });
  }, []);

  // A new day may have started while the app was in the background.
  useEffect(() => {
    if (!bridge) return;
    const sub = AppState.addEventListener("change", (status) => { if (status === "active") setState(bridge.snapshot()); });
    return () => sub.remove();
  }, [bridge]);

  const value = useMemo<AscendContextValue>(() => {
    const run = (work: (b: NonNullable<typeof bridge>) => unknown) => {
      if (!bridge) return;
      void Promise.resolve(work(bridge)).then(() => setState(bridge.snapshot())).catch((error) => console.error(error));
    };
    return {
      ...state,
      hydrated: bridge !== null,
      completeRoutine: (id) => run((b) => b.completeRoutine(id)),
      excuseRoutine: (id) => run((b) => b.excuseRoutine(id)),
      toggleMission: (id) => run((b) => b.toggleMission(id)),
      addMission: (title) => run((b) => b.addMission(title)),
      addRoutine: (title, time, category) => run((b) => b.addRoutine(title, time, category)),
      setContext: (context) => run((b) => b.setContext(context)),
      recordModuleEvent: (kind, amount, label) => run((b) => b.recordModuleEvent(kind, amount, label)),
    };
  }, [bridge, state]);

  if (failed) {
    return <View style={{ flex: 1, justifyContent: "center", padding: 32, backgroundColor: "#0B0B0D" }}>
      <Text selectable style={{ color: C.text, fontSize: 16, lineHeight: 24 }}>ASCEND could not open your records. Your earlier data has not been changed, so please do not uninstall the app.</Text>
    </View>;
  }
  return <AscendContext.Provider value={value}>{children}</AscendContext.Provider>;
}

export function useAscend() {
  const value = useContext(AscendContext);
  if (!value) throw new Error("useAscend must be used inside AscendProvider");
  return value;
}
