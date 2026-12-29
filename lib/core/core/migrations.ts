import type { Db } from './db';

/** Append only. Never edit a migration that has shipped. */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE routine(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     difficulty INTEGER NOT NULL CHECK(difficulty IN (1,2,3)),
     archived_on TEXT);
   CREATE TABLE schedule_version(
     routine_id TEXT NOT NULL REFERENCES routine(id),
     effective_from TEXT NOT NULL,
     weekdays INTEGER NOT NULL CHECK(weekdays BETWEEN 1 AND 127),
     PRIMARY KEY(routine_id, effective_from));
   CREATE TABLE occurrence(
     id TEXT PRIMARY KEY,
     routine_id TEXT NOT NULL REFERENCES routine(id),
     local_date TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','excused')),
     UNIQUE(routine_id, local_date));
   CREATE TABLE domain_event(
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     type TEXT NOT NULL, aggregate_id TEXT NOT NULL, payload TEXT NOT NULL,
     occurred_at TEXT NOT NULL, time_zone TEXT NOT NULL, local_date TEXT NOT NULL);
   CREATE TABLE ledger_entry(
     id INTEGER PRIMARY KEY,
     dedupe_key TEXT NOT NULL UNIQUE,
     event_seq INTEGER NOT NULL REFERENCES domain_event(seq),
     source_id TEXT NOT NULL,
     currency TEXT NOT NULL CHECK(currency IN ('xp','time_minutes')),
     amount INTEGER NOT NULL CHECK(amount <> 0),
     rule_version INTEGER NOT NULL);
   CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE legacy_backup(key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  `CREATE INDEX occurrence_date ON occurrence(local_date);
   CREATE INDEX event_aggregate ON domain_event(aggregate_id, type);
   CREATE INDEX ledger_source ON ledger_entry(source_id);`,
  `ALTER TABLE routine ADD COLUMN essential INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE custom_reward(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     price INTEGER NOT NULL CHECK(price > 0));`,
  `CREATE TABLE task(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     description TEXT NOT NULL DEFAULT '',
     category TEXT NOT NULL DEFAULT 'personal',
     priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 4),
     difficulty INTEGER NOT NULL DEFAULT 1 CHECK(difficulty BETWEEN 1 AND 3),
     estimated_minutes INTEGER CHECK(estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 1440),
     essential INTEGER NOT NULL DEFAULT 0 CHECK(essential IN (0,1)),
     reward_eligible INTEGER NOT NULL DEFAULT 1 CHECK(reward_eligible IN (0,1)),
     created_at TEXT NOT NULL,
     archived_on TEXT);
   CREATE TABLE task_schedule_version(
     task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
     effective_from TEXT NOT NULL,
     effective_until TEXT,
     recurrence TEXT NOT NULL CHECK(recurrence IN ('once','daily','weekly','interval')),
     start_date TEXT NOT NULL,
     end_date TEXT,
     weekdays_mask INTEGER NOT NULL DEFAULT 0 CHECK(weekdays_mask BETWEEN 0 AND 127),
     interval_days INTEGER CHECK(interval_days IS NULL OR interval_days BETWEEN 1 AND 365),
     due_local_time TEXT,
     PRIMARY KEY(task_id,effective_from),
     CHECK(effective_until IS NULL OR effective_until >= effective_from),
     CHECK(end_date IS NULL OR end_date >= start_date),
     CHECK((recurrence = 'weekly' AND weekdays_mask > 0) OR recurrence <> 'weekly'),
     CHECK((recurrence = 'interval' AND interval_days IS NOT NULL) OR recurrence <> 'interval'));
   CREATE TABLE task_occurrence(
     id TEXT PRIMARY KEY,
     task_id TEXT NOT NULL REFERENCES task(id),
     due_date TEXT NOT NULL,
     title_snapshot TEXT NOT NULL,
     difficulty_snapshot INTEGER NOT NULL CHECK(difficulty_snapshot BETWEEN 1 AND 3),
     priority_snapshot INTEGER NOT NULL CHECK(priority_snapshot BETWEEN 1 AND 4),
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','excused','cancelled')),
     excuse_reason TEXT,
     completed_at TEXT,
     UNIQUE(task_id, due_date));
   CREATE TABLE task_dependency(
     task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
     depends_on_task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
     PRIMARY KEY(task_id, depends_on_task_id),
     CHECK(task_id <> depends_on_task_id));
   CREATE TABLE task_subtask(
     id TEXT PRIMARY KEY,
     task_id TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     sort_order INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done')),
     created_at TEXT NOT NULL,
     completed_at TEXT);
   CREATE TABLE low_day_session(
     id TEXT PRIMARY KEY,
     local_date TEXT NOT NULL,
     started_at TEXT NOT NULL,
     ended_at TEXT,
     reason TEXT,
     status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','ended')));
   CREATE TABLE low_day_adjustment(
     id TEXT PRIMARY KEY,
     session_id TEXT NOT NULL REFERENCES low_day_session(id),
     entity_type TEXT NOT NULL CHECK(entity_type IN ('routine_occurrence','task_occurrence','workout')),
     entity_id TEXT NOT NULL,
     original_status TEXT NOT NULL,
     adjustment TEXT NOT NULL,
     created_at TEXT NOT NULL);
   CREATE TABLE wellbeing_checkin(
     id TEXT PRIMARY KEY,
     local_date TEXT NOT NULL,
     energy_level INTEGER CHECK(energy_level IS NULL OR energy_level BETWEEN 1 AND 5),
     mood_level INTEGER CHECK(mood_level IS NULL OR mood_level BETWEEN 1 AND 5),
     sleep_minutes INTEGER CHECK(sleep_minutes IS NULL OR sleep_minutes BETWEEN 0 AND 1440),
     note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     UNIQUE(local_date));
   CREATE TABLE workout_session(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     local_date TEXT NOT NULL,
     started_at TEXT,
     ended_at TEXT,
     status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','completed','skipped')),
     notes TEXT NOT NULL DEFAULT '');
   CREATE TABLE workout_exercise(
     id TEXT PRIMARY KEY,
     session_id TEXT NOT NULL REFERENCES workout_session(id) ON DELETE CASCADE,
     exercise_name TEXT NOT NULL,
     sort_order INTEGER NOT NULL DEFAULT 0,
     sets INTEGER CHECK(sets IS NULL OR sets BETWEEN 1 AND 100),
     reps INTEGER CHECK(reps IS NULL OR reps BETWEEN 1 AND 1000),
     duration_seconds INTEGER CHECK(duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 86400),
     rest_seconds INTEGER CHECK(rest_seconds IS NULL OR rest_seconds BETWEEN 0 AND 3600),
     notes TEXT NOT NULL DEFAULT '');
   CREATE TABLE food_log_entry(
     id TEXT PRIMARY KEY,
     local_date TEXT NOT NULL,
     logged_at TEXT NOT NULL,
     meal_type TEXT NOT NULL CHECK(meal_type IN ('breakfast','lunch','dinner','snack','other')),
     description TEXT NOT NULL CHECK(length(trim(description)) > 0),
     portion_note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL);
   CREATE TABLE hydration_log(
     id TEXT PRIMARY KEY,
     local_date TEXT NOT NULL,
     amount_ml INTEGER NOT NULL CHECK(amount_ml BETWEEN 1 AND 5000),
     logged_at TEXT NOT NULL);
   CREATE TABLE savings_goal(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     currency TEXT NOT NULL CHECK(length(currency) = 3),
     target_minor INTEGER NOT NULL CHECK(target_minor > 0),
     due_date TEXT,
     status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','paused','archived')),
     created_at TEXT NOT NULL);
   CREATE TABLE finance_transaction(
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL CHECK(kind IN ('income','expense','goal_contribution','goal_withdrawal')),
     amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
     currency TEXT NOT NULL CHECK(length(currency) = 3),
     category TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     occurred_on TEXT NOT NULL,
     goal_id TEXT REFERENCES savings_goal(id),
     created_at TEXT NOT NULL,
     CHECK((kind IN ('goal_contribution','goal_withdrawal') AND goal_id IS NOT NULL) OR
           (kind IN ('income','expense') AND goal_id IS NULL)));
   CREATE TABLE finance_budget(
     id TEXT PRIMARY KEY,
     category TEXT NOT NULL,
     currency TEXT NOT NULL CHECK(length(currency) = 3),
     month TEXT NOT NULL CHECK(length(month) = 7),
     limit_minor INTEGER NOT NULL CHECK(limit_minor > 0),
     UNIQUE(category, currency, month));
   CREATE TABLE daily_plan_item(
     id TEXT PRIMARY KEY,
     local_date TEXT NOT NULL,
     entity_type TEXT NOT NULL CHECK(entity_type IN ('routine_occurrence','task_occurrence','workout','custom')),
     entity_id TEXT,
     title_snapshot TEXT NOT NULL,
     start_minute INTEGER CHECK(start_minute IS NULL OR start_minute BETWEEN 0 AND 1439),
     duration_minutes INTEGER CHECK(duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440),
     priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 4),
     status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','done','skipped','moved')),
     sort_order INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE reminder_rule(
     id TEXT PRIMARY KEY,
     entity_type TEXT NOT NULL,
     entity_id TEXT,
     title TEXT NOT NULL,
     local_time TEXT NOT NULL,
     weekdays_mask INTEGER NOT NULL DEFAULT 127 CHECK(weekdays_mask BETWEEN 0 AND 127),
     enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
     quiet_hours_start TEXT,
     quiet_hours_end TEXT,
     created_at TEXT NOT NULL);
   CREATE TABLE app_restriction(
     package_name TEXT PRIMARY KEY,
     display_name TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
     schedule_start TEXT,
     schedule_end TEXT,
     notes TEXT NOT NULL DEFAULT '');
   CREATE TABLE app_usage_session(
     id TEXT PRIMARY KEY,
     package_name TEXT NOT NULL,
     started_at TEXT NOT NULL,
     ended_at TEXT,
     duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK(duration_seconds >= 0),
     charged_minutes INTEGER NOT NULL DEFAULT 0 CHECK(charged_minutes >= 0),
     uncharged_seconds INTEGER NOT NULL DEFAULT 0 CHECK(uncharged_seconds >= 0),
     source TEXT NOT NULL CHECK(source IN ('usage_stats','accessibility','manual','import')),
     reconciled_at TEXT);
   CREATE TABLE assistant_context_item(
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL,
     content_json TEXT NOT NULL,
     source_event_seq INTEGER REFERENCES domain_event(seq),
     user_approved INTEGER NOT NULL DEFAULT 0 CHECK(user_approved IN (0,1)),
     created_at TEXT NOT NULL,
     expires_at TEXT);
   CREATE TABLE sync_outbox(
     id TEXT PRIMARY KEY,
     event_seq INTEGER NOT NULL UNIQUE REFERENCES domain_event(seq),
     payload TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed')),
     attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
     last_attempt_at TEXT);
   CREATE TABLE module_preference(
     module_key TEXT NOT NULL,
     setting_key TEXT NOT NULL,
     setting_value TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     PRIMARY KEY(module_key, setting_key));
   CREATE TABLE achievement(
     id TEXT PRIMARY KEY,
     achievement_key TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     description TEXT NOT NULL,
     threshold INTEGER NOT NULL CHECK(threshold >= 0),
     enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)));
   CREATE TABLE achievement_unlock(
     id TEXT PRIMARY KEY,
     achievement_id TEXT NOT NULL REFERENCES achievement(id),
     unlocked_at TEXT NOT NULL,
     source_event_seq INTEGER REFERENCES domain_event(seq),
     UNIQUE(achievement_id));
   CREATE INDEX task_occurrence_date ON task_occurrence(due_date, status);
   CREATE INDEX task_dependency_source ON task_dependency(depends_on_task_id);
   CREATE INDEX task_schedule_effective ON task_schedule_version(task_id,effective_from,effective_until);
   CREATE INDEX task_subtask_task ON task_subtask(task_id,sort_order);
   CREATE INDEX food_log_date ON food_log_entry(local_date);
   CREATE INDEX hydration_date ON hydration_log(local_date);
   CREATE INDEX workout_date ON workout_session(local_date, status);
   CREATE INDEX finance_date ON finance_transaction(occurred_on, kind);
   CREATE INDEX plan_date ON daily_plan_item(local_date, sort_order);
   CREATE INDEX usage_package_time ON app_usage_session(package_name, started_at);
   CREATE INDEX reminder_enabled ON reminder_rule(enabled, local_time);
   CREATE INDEX assistant_context_expiry ON assistant_context_item(expires_at);`,
  `CREATE TABLE personal_goal(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     description TEXT NOT NULL DEFAULT '',
     area TEXT NOT NULL DEFAULT 'personal',
     priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 4),
     starts_on TEXT,
     due_on TEXT,
     status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed','archived')),
     progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     CHECK(starts_on IS NULL OR due_on IS NULL OR due_on >= starts_on));
   CREATE TABLE goal_dependency(
     goal_id TEXT NOT NULL REFERENCES personal_goal(id) ON DELETE CASCADE,
     depends_on_goal_id TEXT NOT NULL REFERENCES personal_goal(id) ON DELETE CASCADE,
     PRIMARY KEY(goal_id, depends_on_goal_id), CHECK(goal_id <> depends_on_goal_id));
   CREATE TABLE project(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     description TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed','archived')),
     start_date TEXT,
     due_date TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE project_goal(
     project_id TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
     goal_id TEXT NOT NULL REFERENCES personal_goal(id) ON DELETE CASCADE,
     PRIMARY KEY(project_id, goal_id));
   CREATE TABLE project_milestone(
     id TEXT PRIMARY KEY,
     project_id TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     due_date TEXT,
     status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','cancelled')),
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     completed_at TEXT);
   CREATE TABLE milestone_dependency(
     milestone_id TEXT NOT NULL REFERENCES project_milestone(id) ON DELETE CASCADE,
     depends_on_milestone_id TEXT NOT NULL REFERENCES project_milestone(id) ON DELETE CASCADE,
     PRIMARY KEY(milestone_id, depends_on_milestone_id), CHECK(milestone_id <> depends_on_milestone_id));
   CREATE TABLE study_subject(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     description TEXT NOT NULL DEFAULT '',
     colour_token TEXT NOT NULL DEFAULT 'purple',
     archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
     created_at TEXT NOT NULL);
   CREATE TABLE study_topic(
     id TEXT PRIMARY KEY,
     subject_id TEXT NOT NULL REFERENCES study_subject(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     status TEXT NOT NULL DEFAULT 'not_started' CHECK(status IN ('not_started','learning','reviewing','mastered')),
     confidence INTEGER NOT NULL DEFAULT 0 CHECK(confidence BETWEEN 0 AND 5),
     target_date TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE study_session(
     id TEXT PRIMARY KEY,
     subject_id TEXT NOT NULL REFERENCES study_subject(id),
     topic_id TEXT REFERENCES study_topic(id),
     started_at TEXT NOT NULL,
     ended_at TEXT,
     duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(duration_minutes BETWEEN 0 AND 1440),
     method TEXT NOT NULL DEFAULT 'study',
     notes TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','completed','cancelled')));
   CREATE TABLE study_card(
     id TEXT PRIMARY KEY,
     topic_id TEXT NOT NULL REFERENCES study_topic(id) ON DELETE CASCADE,
     prompt TEXT NOT NULL CHECK(length(trim(prompt)) > 0),
     answer TEXT NOT NULL CHECK(length(trim(answer)) > 0),
     due_on TEXT NOT NULL,
     interval_days INTEGER NOT NULL DEFAULT 0 CHECK(interval_days >= 0),
     repetitions INTEGER NOT NULL DEFAULT 0 CHECK(repetitions >= 0),
     ease_factor REAL NOT NULL DEFAULT 2.5 CHECK(ease_factor BETWEEN 1.3 AND 3.0),
     last_reviewed_at TEXT,
     created_at TEXT NOT NULL);
   CREATE TABLE study_review(
     id TEXT PRIMARY KEY,
     card_id TEXT NOT NULL REFERENCES study_card(id) ON DELETE CASCADE,
     quality INTEGER NOT NULL CHECK(quality BETWEEN 0 AND 5),
     reviewed_at TEXT NOT NULL,
     previous_interval_days INTEGER NOT NULL,
     next_interval_days INTEGER NOT NULL);
   CREATE TABLE knowledge_note(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     body TEXT NOT NULL DEFAULT '',
     note_type TEXT NOT NULL DEFAULT 'note' CHECK(note_type IN ('note','idea','journal','book_note','decision','reference')),
     pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
     archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE knowledge_tag(
     id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
   CREATE TABLE note_tag(
     note_id TEXT NOT NULL REFERENCES knowledge_note(id) ON DELETE CASCADE,
     tag_id TEXT NOT NULL REFERENCES knowledge_tag(id) ON DELETE CASCADE,
     PRIMARY KEY(note_id,tag_id));
   CREATE TABLE note_link(
     from_note_id TEXT NOT NULL REFERENCES knowledge_note(id) ON DELETE CASCADE,
     to_note_id TEXT NOT NULL REFERENCES knowledge_note(id) ON DELETE CASCADE,
     relation TEXT NOT NULL DEFAULT 'related',
     PRIMARY KEY(from_note_id,to_note_id), CHECK(from_note_id <> to_note_id));
   CREATE TABLE knowledge_entity_link(
     note_id TEXT NOT NULL REFERENCES knowledge_note(id) ON DELETE CASCADE,
     entity_type TEXT NOT NULL CHECK(entity_type IN ('goal','project','task','routine','study_topic','workout')) ,
     entity_id TEXT NOT NULL,
     relation TEXT NOT NULL DEFAULT 'supports',
     PRIMARY KEY(note_id,entity_type,entity_id));
   CREATE TABLE assistant_memory(
     id TEXT PRIMARY KEY,
     memory_key TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK(kind IN ('preference','goal','workflow','project','learning','other')),
     content TEXT NOT NULL CHECK(length(trim(content)) > 0),
     source TEXT NOT NULL DEFAULT 'user',
     confidence REAL NOT NULL DEFAULT 1 CHECK(confidence BETWEEN 0 AND 1),
     consent_scope TEXT NOT NULL DEFAULT 'local_only' CHECK(consent_scope IN ('local_only','online_allowed','disabled')),
     approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1)),
     expires_at TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE assistant_preference(
     key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE automation_rule(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     trigger_event TEXT NOT NULL,
     condition_json TEXT NOT NULL DEFAULT '{}',
     action_json TEXT NOT NULL,
     approval_required INTEGER NOT NULL DEFAULT 1 CHECK(approval_required IN (0,1)),
     enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE automation_run(
     id TEXT PRIMARY KEY,
     rule_id TEXT NOT NULL REFERENCES automation_rule(id),
     event_seq INTEGER REFERENCES domain_event(seq),
     idempotency_key TEXT NOT NULL UNIQUE,
     status TEXT NOT NULL CHECK(status IN ('proposed','approved','running','completed','rejected','failed')),
     proposed_action_json TEXT NOT NULL,
     result_json TEXT,
     failure_reason TEXT,
     created_at TEXT NOT NULL,
     completed_at TEXT);
   CREATE TABLE context_place(
     id TEXT PRIMARY KEY,
     label TEXT NOT NULL CHECK(length(trim(label)) > 0),
     place_type TEXT NOT NULL CHECK(place_type IN ('home','school','work','gym','other')),
     enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
     created_at TEXT NOT NULL);
   CREATE TABLE context_rule(
     id TEXT PRIMARY KEY,
     place_id TEXT REFERENCES context_place(id) ON DELETE CASCADE,
     trigger_type TEXT NOT NULL CHECK(trigger_type IN ('enter_place','leave_place','time_window','manual')),
     action_hint TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
     created_at TEXT NOT NULL);
   CREATE TABLE dashboard_card(
     id TEXT PRIMARY KEY,
     card_key TEXT NOT NULL,
     position INTEGER NOT NULL,
     column_span INTEGER NOT NULL DEFAULT 1 CHECK(column_span BETWEEN 1 AND 4),
     visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)),
     config_json TEXT NOT NULL DEFAULT '{}',
     UNIQUE(card_key));
   CREATE TABLE search_document(
     id TEXT PRIMARY KEY,
     entity_type TEXT NOT NULL,
     entity_id TEXT NOT NULL,
     title TEXT NOT NULL,
     body TEXT NOT NULL DEFAULT '',
     updated_at TEXT NOT NULL,
     UNIQUE(entity_type,entity_id));
   CREATE TABLE planning_scenario(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     local_date TEXT NOT NULL,
     assumptions_json TEXT NOT NULL DEFAULT '{}',
     status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','applied','discarded')),
     created_at TEXT NOT NULL,
     applied_at TEXT);
   CREATE TABLE planning_scenario_item(
     id TEXT PRIMARY KEY,
     scenario_id TEXT NOT NULL REFERENCES planning_scenario(id) ON DELETE CASCADE,
     source_type TEXT NOT NULL,
     source_id TEXT,
     title TEXT NOT NULL,
     start_minute INTEGER CHECK(start_minute BETWEEN 0 AND 1439),
     duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 1 AND 1440),
     priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 4),
     locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0,1)));
   CREATE TABLE undo_action(
     id TEXT PRIMARY KEY,
     action_type TEXT NOT NULL,
     aggregate_id TEXT NOT NULL,
     before_json TEXT NOT NULL,
     after_json TEXT NOT NULL,
     source_event_seq INTEGER REFERENCES domain_event(seq),
     created_at TEXT NOT NULL,
     expires_at TEXT,
     status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','processing','undone','failed')),
     undone_at TEXT);
   CREATE TABLE automation_evaluation(
     event_seq INTEGER PRIMARY KEY REFERENCES domain_event(seq),
     evaluated_at TEXT NOT NULL,
     matched_rules INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE privacy_consent(
     scope TEXT PRIMARY KEY,
     granted INTEGER NOT NULL CHECK(granted IN (0,1)),
     updated_at TEXT NOT NULL,
     explanation TEXT NOT NULL DEFAULT '');
   CREATE TABLE security_audit(
     id TEXT PRIMARY KEY,
     action TEXT NOT NULL,
     resource_type TEXT NOT NULL,
     resource_id TEXT,
     outcome TEXT NOT NULL CHECK(outcome IN ('allowed','denied','completed','failed')),
     details_json TEXT NOT NULL DEFAULT '{}',
     occurred_at TEXT NOT NULL);
   CREATE TABLE diagnostic_sample(
     id TEXT PRIMARY KEY,
     component TEXT NOT NULL,
     metric TEXT NOT NULL,
     value REAL NOT NULL,
     unit TEXT NOT NULL DEFAULT '',
     recorded_at TEXT NOT NULL);
   CREATE TABLE background_job(
     id TEXT PRIMARY KEY,
     job_type TEXT NOT NULL,
     idempotency_key TEXT NOT NULL UNIQUE,
     payload_json TEXT NOT NULL DEFAULT '{}',
     status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled')),
     attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
     run_after TEXT NOT NULL,
     last_error TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE external_cache(
     cache_key TEXT PRIMARY KEY,
     provider TEXT NOT NULL,
     payload_json TEXT NOT NULL,
     fetched_at TEXT NOT NULL,
     expires_at TEXT NOT NULL,
     etag TEXT);
   CREATE INDEX goal_status_priority ON personal_goal(status,priority,due_on);
   CREATE INDEX project_status ON project(status,due_date);
   CREATE INDEX study_topic_subject ON study_topic(subject_id,status);
   CREATE INDEX study_card_due ON study_card(due_on,topic_id);
   CREATE INDEX study_session_date ON study_session(started_at,status);
   CREATE INDEX knowledge_note_updated ON knowledge_note(updated_at DESC);
   CREATE INDEX note_tag_tag ON note_tag(tag_id,note_id);
   CREATE INDEX assistant_memory_kind ON assistant_memory(kind,approved,expires_at);
   CREATE INDEX automation_trigger ON automation_rule(trigger_event,enabled);
   CREATE INDEX automation_run_status ON automation_run(status,created_at);
   CREATE INDEX knowledge_entity_lookup ON knowledge_entity_link(entity_type,entity_id);
   CREATE INDEX undo_ready ON undo_action(status,created_at);
   CREATE INDEX context_rule_enabled ON context_rule(enabled,trigger_type);
   CREATE INDEX search_document_title ON search_document(title);
   CREATE INDEX scenario_date ON planning_scenario(local_date,status);
   CREATE INDEX audit_resource ON security_audit(resource_type,resource_id,occurred_at);
   CREATE INDEX diagnostic_component ON diagnostic_sample(component,recorded_at);
   CREATE INDEX background_job_due ON background_job(status,run_after);
   CREATE INDEX external_cache_expiry ON external_cache(expires_at);`,
  `CREATE TABLE goal_item_link(
     goal_id TEXT NOT NULL REFERENCES personal_goal(id) ON DELETE CASCADE,
     entity_type TEXT NOT NULL CHECK(entity_type IN ('task','routine','project_milestone','study_topic','workout')),
     entity_id TEXT NOT NULL,
     weight REAL NOT NULL DEFAULT 1 CHECK(weight > 0 AND weight <= 10),
     created_at TEXT NOT NULL,
     PRIMARY KEY(goal_id,entity_type,entity_id));
   CREATE INDEX goal_item_link_entity ON goal_item_link(entity_type,entity_id);
   CREATE INDEX domain_event_seq_type ON domain_event(seq,type);`,
  `CREATE TABLE calendar_event(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     description TEXT NOT NULL DEFAULT '',
     event_type TEXT NOT NULL CHECK(event_type IN ('event','appointment','birthday','deadline','personal')),
     local_date TEXT NOT NULL,
     start_minute INTEGER NOT NULL CHECK(start_minute BETWEEN 0 AND 1439),
     duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK(duration_minutes BETWEEN 1 AND 1440),
     all_day INTEGER NOT NULL DEFAULT 0 CHECK(all_day IN (0,1)),
     location_label TEXT NOT NULL DEFAULT '',
     recurrence TEXT NOT NULL DEFAULT 'none' CHECK(recurrence IN ('none','daily','weekly','monthly','yearly')),
     recurrence_until TEXT,
     linked_entity_type TEXT,
     linked_entity_id TEXT,
     status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','completed','cancelled')),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     CHECK(recurrence_until IS NULL OR recurrence_until >= local_date));
   CREATE TABLE calendar_event_exception(
     event_id TEXT NOT NULL REFERENCES calendar_event(id) ON DELETE CASCADE,
     local_date TEXT NOT NULL,
     exception_type TEXT NOT NULL CHECK(exception_type IN ('cancelled','completed','skipped')),
     created_at TEXT NOT NULL,
     PRIMARY KEY(event_id,local_date));
   CREATE TABLE contact_reminder(
     id TEXT PRIMARY KEY,
     display_name TEXT NOT NULL CHECK(length(trim(display_name)) > 0),
     relationship_label TEXT NOT NULL DEFAULT '',
     birthday_month INTEGER CHECK(birthday_month BETWEEN 1 AND 12),
     birthday_day INTEGER CHECK(birthday_day BETWEEN 1 AND 31),
     reminder_days_before INTEGER NOT NULL DEFAULT 1 CHECK(reminder_days_before BETWEEN 0 AND 30),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     CHECK((birthday_month IS NULL AND birthday_day IS NULL) OR (birthday_month IS NOT NULL AND birthday_day IS NOT NULL)));
   CREATE TABLE shopping_list(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','archived')),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE shopping_item(
     id TEXT PRIMARY KEY,
     list_id TEXT NOT NULL REFERENCES shopping_list(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     quantity_note TEXT NOT NULL DEFAULT '',
     category TEXT NOT NULL DEFAULT 'general',
     checked INTEGER NOT NULL DEFAULT 0 CHECK(checked IN (0,1)),
     created_at TEXT NOT NULL,
     checked_at TEXT);
   CREATE TABLE household_asset(
     id TEXT PRIMARY KEY,
     label TEXT NOT NULL CHECK(length(trim(label)) > 0),
     category TEXT NOT NULL DEFAULT 'general',
     location_note TEXT NOT NULL DEFAULT '',
     notes TEXT NOT NULL DEFAULT '',
     archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE maintenance_schedule(
     id TEXT PRIMARY KEY,
     asset_id TEXT NOT NULL REFERENCES household_asset(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     interval_days INTEGER CHECK(interval_days IS NULL OR interval_days BETWEEN 1 AND 3650),
     last_done_on TEXT,
     next_due_on TEXT,
     enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE maintenance_log(
     id TEXT PRIMARY KEY,
     schedule_id TEXT NOT NULL REFERENCES maintenance_schedule(id) ON DELETE CASCADE,
     completed_on TEXT NOT NULL,
     notes TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL);
   CREATE TABLE personal_book(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     authors_json TEXT NOT NULL DEFAULT '[]',
     open_library_key TEXT,
     isbn TEXT,
     total_pages INTEGER CHECK(total_pages IS NULL OR total_pages > 0),
     current_page INTEGER NOT NULL DEFAULT 0 CHECK(current_page >= 0),
     status TEXT NOT NULL DEFAULT 'to_read' CHECK(status IN ('to_read','reading','paused','completed','abandoned')),
     started_on TEXT,
     completed_on TEXT,
     notes TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     CHECK(total_pages IS NULL OR current_page <= total_pages));
   CREATE TABLE book_reading_session(
     id TEXT PRIMARY KEY,
     book_id TEXT NOT NULL REFERENCES personal_book(id) ON DELETE CASCADE,
     local_date TEXT NOT NULL,
     duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 1 AND 1440),
     page_from INTEGER,
     page_to INTEGER,
     notes TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     CHECK(page_from IS NULL OR page_from >= 0),
     CHECK(page_to IS NULL OR page_to >= 0),
     CHECK(page_from IS NULL OR page_to IS NULL OR page_to >= page_from));
   CREATE TABLE practical_skill(
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL CHECK(length(trim(title)) > 0),
     area TEXT NOT NULL DEFAULT 'personal',
     description TEXT NOT NULL DEFAULT '',
     proficiency TEXT NOT NULL DEFAULT 'new' CHECK(proficiency IN ('new','developing','confident','demonstrated')),
     target TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL);
   CREATE TABLE skill_practice(
     id TEXT PRIMARY KEY,
     skill_id TEXT NOT NULL REFERENCES practical_skill(id) ON DELETE CASCADE,
     local_date TEXT NOT NULL,
     duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 1 AND 1440),
     reflection TEXT NOT NULL DEFAULT '',
     evidence_note TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL);
   CREATE INDEX calendar_date_status ON calendar_event(local_date,status);
   CREATE INDEX contact_birthday ON contact_reminder(birthday_month,birthday_day);
   CREATE INDEX shopping_items_list ON shopping_item(list_id,checked);
   CREATE INDEX maintenance_due ON maintenance_schedule(enabled,next_due_on);
   CREATE INDEX book_status ON personal_book(status,updated_at DESC);
   CREATE INDEX reading_session_book ON book_reading_session(book_id,local_date DESC);
   CREATE INDEX skill_practice_date ON skill_practice(skill_id,local_date DESC);`,
  `ALTER TABLE knowledge_note ADD COLUMN local_date TEXT;
   CREATE INDEX knowledge_journal_date ON knowledge_note(note_type,local_date DESC);`,
];

export function migrate(db: Db, migrations: readonly string[] = MIGRATIONS): void {
  const current = db.first<{ user_version: number }>('PRAGMA user_version')!.user_version;
  if (current > migrations.length) {
    throw new Error(`Database version ${current} is newer than this app understands`);
  }
  for (let v = current; v < migrations.length; v++) {
    db.transaction(() => {
      db.exec(migrations[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
