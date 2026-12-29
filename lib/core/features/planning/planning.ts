export interface PlanCandidate {
  id: string;
  title: string;
  durationMinutes: number;
  priority: 1 | 2 | 3 | 4;
  essential?: boolean;
  earliestStartMinute?: number;
  deadlineMinute?: number;
}
export interface PlannedBlock extends PlanCandidate {
  startMinute: number;
  endMinute: number;
}
export interface DailyPlanResult {
  scheduled: PlannedBlock[];
  unscheduled: Array<{ candidate: PlanCandidate; reason: 'outside_available_window' | 'deadline_conflict' }>;
}

/**
 * Deterministic, offline-first planning helper. It proposes a schedule; it never
 * silently changes task due dates or marks tasks complete.
 */
export function buildDailyPlan(
  candidates: PlanCandidate[],
  window: { startMinute: number; endMinute: number },
  fixedBlocks: Array<{ startMinute: number; endMinute: number }> = [],
): DailyPlanResult {
  if (!Number.isInteger(window.startMinute) || !Number.isInteger(window.endMinute) ||
      window.startMinute < 0 || window.endMinute > 1440 || window.endMinute <= window.startMinute) {
    throw new Error('Invalid planning window');
  }
  // Clip to the window and merge overlaps: real commitments do both, and none may be ignored.
  const occupied: Array<{ startMinute: number; endMinute: number }> = [];
  for (const b of fixedBlocks
    .filter((b) => Number.isInteger(b.startMinute) && Number.isInteger(b.endMinute))
    .map((b) => ({ startMinute: Math.max(b.startMinute, window.startMinute), endMinute: Math.min(b.endMinute, window.endMinute) }))
    .filter((b) => b.endMinute > b.startMinute)
    .sort((a, b) => a.startMinute - b.startMinute)) {
    const last = occupied[occupied.length - 1];
    if (last && b.startMinute <= last.endMinute) last.endMinute = Math.max(last.endMinute, b.endMinute);
    else occupied.push(b);
  }
  const ordered = [...candidates].sort((a, b) => Number(Boolean(b.essential)) - Number(Boolean(a.essential)) ||
    b.priority - a.priority || (a.deadlineMinute ?? 1441) - (b.deadlineMinute ?? 1441) || a.id.localeCompare(b.id));
  const scheduled: PlannedBlock[] = [];
  const unscheduled: DailyPlanResult['unscheduled'] = [];
  for (const candidate of ordered) {
    if (!candidate.id || !candidate.title.trim() || !Number.isInteger(candidate.durationMinutes) || candidate.durationMinutes < 1 ||
        !Number.isInteger(candidate.priority) || candidate.priority < 1 || candidate.priority > 4) {
      throw new Error(`Invalid planning candidate: ${candidate.id || '(missing id)'}`);
    }
    let cursor = Math.max(window.startMinute, candidate.earliestStartMinute ?? window.startMinute);
    let placed: PlannedBlock | null = null;
    for (const block of [...occupied, ...scheduled].sort((a, b) => a.startMinute - b.startMinute)) {
      if (cursor + candidate.durationMinutes <= block.startMinute) {
        placed = { ...candidate, startMinute: cursor, endMinute: cursor + candidate.durationMinutes };
        break;
      }
      cursor = Math.max(cursor, block.endMinute);
    }
    if (!placed && cursor + candidate.durationMinutes <= window.endMinute) {
      placed = { ...candidate, startMinute: cursor, endMinute: cursor + candidate.durationMinutes };
    }
    if (placed && (candidate.deadlineMinute === undefined || placed.endMinute <= candidate.deadlineMinute)) {
      scheduled.push(placed);
    } else {
      unscheduled.push({ candidate, reason: cursor + candidate.durationMinutes > window.endMinute ? 'outside_available_window' : 'deadline_conflict' });
    }
  }
  return { scheduled: scheduled.sort((a, b) => a.startMinute - b.startMinute), unscheduled };
}
