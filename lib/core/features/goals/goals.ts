import { isLocalDate } from '../../core/dates';
import { appendEvent, Context, runCommand } from '../../core/events';

export interface GoalInput {
  title: string; description?: string; area?: string; priority?: number;
  startsOn?: string; dueOn?: string;
}
const invalid = { ok: false as const, error: 'invalid' as const };

function wouldCycle(db: Context['db'], table: 'goal_dependency' | 'milestone_dependency', from: string, to: string): boolean {
  const rows = db.all<{ source: string; target: string }>(
    table === 'goal_dependency'
      ? 'SELECT goal_id AS source, depends_on_goal_id AS target FROM goal_dependency'
      : 'SELECT milestone_id AS source, depends_on_milestone_id AS target FROM milestone_dependency',
  );
  const edges = new Map<string, string[]>();
  for (const row of rows) edges.set(row.source, [...(edges.get(row.source) ?? []), row.target]);
  const seen = new Set<string>();
  const visit = (node: string): boolean => {
    if (node === from) return true;
    if (seen.has(node)) return false;
    seen.add(node);
    return (edges.get(node) ?? []).some(visit);
  };
  return visit(to);
}

export function goalCommands(ctx: Context) {
  const { db } = ctx;
  return {
    create(input: GoalInput) {
      return runCommand(db, () => {
        const title = input.title.trim();
        if (!title || title.length > 140 || (input.priority !== undefined && ![1,2,3,4].includes(input.priority)) ||
            (input.startsOn !== undefined && !isLocalDate(input.startsOn)) ||
            (input.dueOn !== undefined && !isLocalDate(input.dueOn)) ||
            (input.startsOn && input.dueOn && input.dueOn < input.startsOn)) return invalid;
        const id = ctx.newId(); const now = ctx.clock.now().toISOString();
        db.run(`INSERT INTO personal_goal(id,title,description,area,priority,starts_on,due_on,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?)`, [id,title,input.description?.trim() ?? '',(input.area ?? 'personal').trim() || 'personal',
          input.priority ?? 2,input.startsOn ?? null,input.dueOn ?? null,now,now]);
        appendEvent(ctx,'goal.created',id,{title,area:input.area ?? 'personal'});
        return {ok:true as const,changed:true,id};
      });
    },
    setProgress(id: string, progress: number) {
      return runCommand(db, () => {
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) return invalid;
        const exists = db.first<{status:string}>('SELECT status FROM personal_goal WHERE id=?',[id]);
        if (!exists) return {ok:false as const,error:'not_found' as const};
        const status = progress === 100 ? 'completed' : exists.status === 'completed' ? 'active' : exists.status;
        db.run('UPDATE personal_goal SET progress=?,status=?,updated_at=? WHERE id=?',
          [progress,status,ctx.clock.now().toISOString(),id]);
        appendEvent(ctx,'goal.progress_changed',id,{progress,status});
        return {ok:true as const,changed:true,id};
      });
    },
    linkProject(projectId: string, goalId: string) {
      return runCommand(db, () => {
        if (!db.first('SELECT 1 FROM project WHERE id=?', [projectId]) || !db.first('SELECT 1 FROM personal_goal WHERE id=?', [goalId])) return invalid;
        db.run('INSERT OR IGNORE INTO project_goal(project_id,goal_id) VALUES (?,?)', [projectId, goalId]);
        appendEvent(ctx, 'goal.project_linked', goalId, { projectId });
        return { ok: true as const, changed: true, id: goalId };
      });
    },
    linkItem(goalId: string, entityType: 'task' | 'routine' | 'project_milestone' | 'study_topic' | 'workout', entityId: string, weight = 1) {
      return runCommand(db, () => {
        const tableByType = { task: 'task', routine: 'routine', project_milestone: 'project_milestone', study_topic: 'study_topic', workout: 'workout_session' } as const;
        const table = tableByType[entityType];
        if (!table || !db.first('SELECT 1 FROM personal_goal WHERE id=?', [goalId]) || !db.first(`SELECT 1 FROM ${table} WHERE id=?`, [entityId]) || !Number.isFinite(weight) || weight <= 0 || weight > 10) return invalid;
        db.run('INSERT INTO goal_item_link(goal_id,entity_type,entity_id,weight,created_at) VALUES (?,?,?,?,?) ON CONFLICT(goal_id,entity_type,entity_id) DO UPDATE SET weight=excluded.weight', [goalId, entityType, entityId, weight, ctx.clock.now().toISOString()]);
        appendEvent(ctx, 'goal.item_linked', goalId, { entityType, entityId, weight });
        return { ok: true as const, changed: true, id: goalId };
      });
    },
    unlinkItem(goalId: string, entityType: 'task' | 'routine' | 'project_milestone' | 'study_topic' | 'workout', entityId: string) {
      return runCommand(db, () => {
        const r = db.run('DELETE FROM goal_item_link WHERE goal_id=? AND entity_type=? AND entity_id=?', [goalId, entityType, entityId]);
        if (!r.changes) return { ok: false as const, error: 'not_found' as const };
        appendEvent(ctx, 'goal.item_unlinked', goalId, { entityType, entityId });
        return { ok: true as const, changed: true, id: goalId };
      });
    },
    syncLinkedProgress(goalId: string) {
      return runCommand(db, () => {
        const goal = db.first<{ status: string }>('SELECT status FROM personal_goal WHERE id=?', [goalId]);
        if (!goal) return { ok: false as const, error: 'not_found' as const };
        if (goal.status === 'archived') return { ok: false as const, error: 'blocked' as const };
        const links = db.all<{ entity_type: string; entity_id: string; weight: number }>('SELECT entity_type,entity_id,weight FROM goal_item_link WHERE goal_id=?', [goalId]);
        let weighted = 0, totalWeight = 0;
        for (const link of links) {
          let ratio: number | null = null;
          if (link.entity_type === 'task') {
            const r = db.first<{ total: number; done: number }>("SELECT COUNT(*) AS total,SUM(status='done') AS done FROM task_occurrence WHERE task_id=? AND status IN ('done','pending')", [link.entity_id]);
            if (r?.total) ratio = r.done / r.total;
          } else if (link.entity_type === 'routine') {
            const r = db.first<{ total: number; done: number }>("SELECT COUNT(*) AS total,SUM(status='done') AS done FROM occurrence WHERE routine_id=? AND status IN ('done','pending')", [link.entity_id]);
            if (r?.total) ratio = r.done / r.total;
          } else if (link.entity_type === 'project_milestone') {
            const r = db.first<{ status: string }>('SELECT status FROM project_milestone WHERE id=?', [link.entity_id]);
            if (r && r.status !== 'cancelled') ratio = r.status === 'done' ? 1 : 0;
          } else if (link.entity_type === 'study_topic') {
            const r = db.first<{ status: string; confidence: number }>('SELECT status,confidence FROM study_topic WHERE id=?', [link.entity_id]);
            if (r) ratio = r.status === 'mastered' ? 1 : Math.max(0, Math.min(1, r.confidence / 5));
          } else if (link.entity_type === 'workout') {
            const r = db.first<{ status: string }>('SELECT status FROM workout_session WHERE id=?', [link.entity_id]);
            if (r) ratio = r.status === 'completed' ? 1 : 0;
          }
          if (ratio !== null) { weighted += ratio * link.weight; totalWeight += link.weight; }
        }
        if (!totalWeight) return { ok: false as const, error: 'blocked' as const };
        const progress = Math.round(weighted / totalWeight * 100);
        const status = progress === 100 ? 'completed' : goal.status === 'paused' ? 'paused' : 'active';
        db.run('UPDATE personal_goal SET progress=?,status=?,updated_at=? WHERE id=?', [progress, status, ctx.clock.now().toISOString(), goalId]);
        appendEvent(ctx, 'goal.progress_synced', goalId, { progress, linkedItems: links.length });
        return { ok: true as const, changed: true, id: goalId };
      });
    },
    addDependency(goalId: string, dependsOnGoalId: string) {
      return runCommand(db, () => {
        if (goalId === dependsOnGoalId || !db.first('SELECT 1 FROM personal_goal WHERE id=?',[goalId]) ||
            !db.first('SELECT 1 FROM personal_goal WHERE id=?',[dependsOnGoalId])) return invalid;
        if (wouldCycle(db,'goal_dependency',goalId,dependsOnGoalId)) return {ok:false as const,error:'blocked' as const};
        db.run('INSERT OR IGNORE INTO goal_dependency(goal_id,depends_on_goal_id) VALUES (?,?)',[goalId,dependsOnGoalId]);
        appendEvent(ctx,'goal.dependency_added',goalId,{dependsOnGoalId});
        return {ok:true as const,changed:true,id:goalId};
      });
    },
    createProject(title: string, description = '', dueDate?: string) {
      return runCommand(db, () => {
        const clean=title.trim(); if(!clean || clean.length>140 || (dueDate!==undefined && !isLocalDate(dueDate))) return invalid;
        const id=ctx.newId(), now=ctx.clock.now().toISOString();
        db.run('INSERT INTO project(id,title,description,due_date,created_at,updated_at) VALUES (?,?,?,?,?,?)',
          [id,clean,description.trim(),dueDate ?? null,now,now]);
        appendEvent(ctx,'project.created',id,{title:clean});
        return {ok:true as const,changed:true,id};
      });
    },
    addMilestone(projectId: string,title: string,dueDate?: string) {
      return runCommand(db, () => {
        const clean=title.trim(); if(!clean || clean.length>140 || !db.first('SELECT 1 FROM project WHERE id=?',[projectId]) ||
            (dueDate!==undefined && !isLocalDate(dueDate))) return invalid;
        const id=ctx.newId(); db.run(`INSERT INTO project_milestone(id,project_id,title,due_date,created_at)
          VALUES (?,?,?,?,?)`,[id,projectId,clean,dueDate ?? null,ctx.clock.now().toISOString()]);
        appendEvent(ctx,'project.milestone_created',id,{projectId,title:clean});
        return {ok:true as const,changed:true,id};
      });
    },
    addMilestoneDependency(milestoneId: string, dependsOnId: string) {
      return runCommand(db, () => {
        if(milestoneId===dependsOnId || !db.first('SELECT 1 FROM project_milestone WHERE id=?',[milestoneId]) ||
          !db.first('SELECT 1 FROM project_milestone WHERE id=?',[dependsOnId])) return invalid;
        if(wouldCycle(db,'milestone_dependency',milestoneId,dependsOnId)) return {ok:false as const,error:'blocked' as const};
        db.run('INSERT OR IGNORE INTO milestone_dependency(milestone_id,depends_on_milestone_id) VALUES (?,?)',[milestoneId,dependsOnId]);
        appendEvent(ctx,'project.milestone_dependency_added',milestoneId,{dependsOnId});
        return {ok:true as const,changed:true,id:milestoneId};
      });
    },
    completeMilestone(id: string) {
      return runCommand(db, () => {
        const row=db.first<{project_id:string,status:string}>(`SELECT project_id,status FROM project_milestone WHERE id=?`,[id]);
        if(!row) return {ok:false as const,error:'not_found' as const};
        if(row.status==='done') return {ok:true as const,changed:false,id};
        if(row.status!=='pending') return invalid;
        const blocked=db.first(`SELECT 1 FROM milestone_dependency d JOIN project_milestone m ON m.id=d.depends_on_milestone_id
          WHERE d.milestone_id=? AND m.status<>'done' LIMIT 1`,[id]);
        if(blocked) return {ok:false as const,error:'blocked' as const};
        db.run("UPDATE project_milestone SET status='done',completed_at=? WHERE id=?",[ctx.clock.now().toISOString(),id]);
        appendEvent(ctx,'project.milestone_completed',id,{projectId:row.project_id});
        return {ok:true as const,changed:true,id};
      });
    },
  };
}

export function goalQueries(ctx: Context) {
  return {
    list(status='active') { return ctx.db.all(`SELECT * FROM personal_goal WHERE status=? ORDER BY priority,due_on`,[status]); },
    linkedItems(goalId: string) { return ctx.db.all(`SELECT entity_type AS entityType,entity_id AS entityId,weight FROM goal_item_link WHERE goal_id=? ORDER BY entity_type,entity_id`, [goalId]); },
    linkedProjects(goalId: string) { return ctx.db.all(`SELECT p.id,p.title,p.status,p.due_date AS dueDate FROM project_goal pg JOIN project p ON p.id=pg.project_id WHERE pg.goal_id=? ORDER BY p.due_date`, [goalId]); },
    graph(goalId: string) {
      return { dependsOn:ctx.db.all(`SELECT g.id,g.title,g.status FROM goal_dependency d JOIN personal_goal g ON g.id=d.depends_on_goal_id WHERE d.goal_id=?`,[goalId]),
        unlocks:ctx.db.all(`SELECT g.id,g.title,g.status FROM goal_dependency d JOIN personal_goal g ON g.id=d.goal_id WHERE d.depends_on_goal_id=?`,[goalId]) };
    },
    projectBoard(projectId: string) {
      return ctx.db.all(`SELECT m.id,m.title,m.due_date AS dueDate,m.status,m.sort_order AS sortOrder,
        EXISTS(SELECT 1 FROM milestone_dependency d JOIN project_milestone p ON p.id=d.depends_on_milestone_id
          WHERE d.milestone_id=m.id AND p.status<>'done') AS blocked
        FROM project_milestone m WHERE project_id=? ORDER BY sort_order,due_date`,[projectId]);
    },
  };
}
