import { addDays, isLocalDate, LocalDate, weekday } from '../../core/dates';
import { appendEvent, Context, runCommand, today } from '../../core/events';

const invalid = { ok: false as const, error: 'invalid' as const };

type EventType = 'event' | 'appointment' | 'birthday' | 'deadline' | 'personal';
type Recurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

function repeatsOn(start: string, date: string, recurrence: Recurrence, until?: string | null): boolean {
  if (!isLocalDate(date) || date < start || (until && date > until)) return false;
  if (recurrence === 'none') return date === start;
  if (recurrence === 'daily') return true;
  const a = new Date(`${start}T00:00:00Z`), b = new Date(`${date}T00:00:00Z`);
  if (recurrence === 'weekly') return weekday(start) === weekday(date);
  // Short months use their last day, so the 31st and 29 February are never silently skipped.
  const lastDay = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const dayMatches = b.getUTCDate() === Math.min(a.getUTCDate(), lastDay);
  return recurrence === 'monthly' ? dayMatches : a.getUTCMonth() === b.getUTCMonth() && dayMatches;
}

export function organizerCommands(ctx: Context) {
  const { db } = ctx;
  return {
    createEvent(input: { title: string; description?: string; type: EventType; date: LocalDate; startMinute: number; durationMinutes?: number; allDay?: boolean; locationLabel?: string; recurrence?: Recurrence; recurrenceUntil?: LocalDate; linkedEntityType?: string; linkedEntityId?: string }) {
      return runCommand(db, () => {
        const title = input.title.trim();
        const recurrence = input.recurrence ?? 'none';
        const duration = input.durationMinutes ?? 60;
        if (!title || title.length > 160 || (input.description?.length ?? 0) > 3000 || !isLocalDate(input.date) ||
            !Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute > 1439 ||
            !Number.isInteger(duration) || duration < 1 || duration > 1440 ||
            !['event','appointment','birthday','deadline','personal'].includes(input.type) ||
            !['none','daily','weekly','monthly','yearly'].includes(recurrence) ||
            (input.recurrenceUntil !== undefined && (!isLocalDate(input.recurrenceUntil) || input.recurrenceUntil < input.date)) ||
            (input.locationLabel?.length ?? 0) > 160 ||
            (input.linkedEntityType !== undefined && !['task','routine','goal','project','project_milestone','workout','study_topic','personal_book'].includes(input.linkedEntityType)) ||
            (input.linkedEntityId && input.linkedEntityId.length > 160) ||
            Boolean(input.linkedEntityType) !== Boolean(input.linkedEntityId)) return invalid;
        const id = ctx.newId(), now = ctx.clock.now().toISOString();
        db.run(`INSERT INTO calendar_event(id,title,description,event_type,local_date,start_minute,duration_minutes,all_day,location_label,recurrence,recurrence_until,linked_entity_type,linked_entity_id,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id,title,input.description?.trim() ?? '',input.type,input.date,input.startMinute,duration, input.allDay ? 1 : 0,input.locationLabel?.trim() ?? '',recurrence,input.recurrenceUntil ?? null,input.linkedEntityType ?? null,input.linkedEntityId ?? null,now,now]);
        appendEvent(ctx, 'calendar.event_created', id, { type: input.type, date: input.date, recurrence });
        return { ok: true as const, changed: true, id };
      });
    },
    setEventStatus(id: string, status: 'planned' | 'completed' | 'cancelled') {
      return runCommand(db, () => {
        const r = db.run('UPDATE calendar_event SET status=?,updated_at=? WHERE id=?', [status,ctx.clock.now().toISOString(),id]);
        if (!r.changes) return { ok: false as const, error: 'not_found' as const };
        appendEvent(ctx, 'calendar.event_status_changed', id, { status });
        return { ok: true as const, changed: true, id };
      });
    },
    setOccurrenceStatus(eventId: string, date: LocalDate, status: 'cancelled' | 'completed' | 'skipped') {
      return runCommand(db, () => {
        const event = db.first<{ local_date: string; recurrence: Recurrence; recurrence_until: string | null }>('SELECT local_date,recurrence,recurrence_until FROM calendar_event WHERE id=?', [eventId]);
        if (!event) return { ok: false as const, error: 'not_found' as const };
        if (!repeatsOn(event.local_date,date,event.recurrence,event.recurrence_until)) return invalid;
        db.run(`INSERT INTO calendar_event_exception(event_id,local_date,exception_type,created_at) VALUES (?,?,?,?)
          ON CONFLICT(event_id,local_date) DO UPDATE SET exception_type=excluded.exception_type,created_at=excluded.created_at`, [eventId,date,status,ctx.clock.now().toISOString()]);
        appendEvent(ctx, 'calendar.occurrence_status_changed', eventId, { date, status });
        return { ok: true as const, changed: true, id: eventId };
      });
    },
    addBirthdayReminder(input: { displayName: string; relationship?: string; month: number; day: number; daysBefore?: number }) {
      return runCommand(db, () => {
        const name = input.displayName.trim(), relation = input.relationship?.trim() ?? '', before = input.daysBefore ?? 1;
        if (!name || name.length > 100 || relation.length > 60 || !Number.isInteger(input.month) || input.month < 1 || input.month > 12 ||
            !Number.isInteger(input.day) || input.day < 1 || input.day > 31 || !isLocalDate(`2000-${String(input.month).padStart(2,'0')}-${String(input.day).padStart(2,'0')}`) || !Number.isInteger(before) || before < 0 || before > 30) return invalid;
        const id = ctx.newId(), now = ctx.clock.now().toISOString();
        db.run('INSERT INTO contact_reminder(id,display_name,relationship_label,birthday_month,birthday_day,reminder_days_before,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', [id,name,relation,input.month,input.day,before,now,now]);
        appendEvent(ctx, 'organizer.birthday_added', id, { month: input.month, day: input.day });
        return { ok: true as const, changed: true, id };
      });
    },
    createShoppingList(title: string) {
      return runCommand(db, () => {
        const t = title.trim(); if (!t || t.length > 100) return invalid;
        const id = ctx.newId(), now = ctx.clock.now().toISOString();
        db.run('INSERT INTO shopping_list(id,title,created_at,updated_at) VALUES (?,?,?,?)', [id,t,now,now]);
        appendEvent(ctx, 'organizer.shopping_list_created', id, { title: t });
        return { ok: true as const, changed: true, id };
      });
    },
    addShoppingItem(listId: string, title: string, quantityNote = '', category = 'general') {
      return runCommand(db, () => {
        const t=title.trim(), q=quantityNote.trim(), c=category.trim();
        if (!db.first('SELECT 1 FROM shopping_list WHERE id=? AND status=\'active\'', [listId])) return { ok: false as const, error: 'not_found' as const };
        if (!t || t.length > 120 || q.length > 80 || !c || c.length > 50) return invalid;
        const id=ctx.newId(); db.run('INSERT INTO shopping_item(id,list_id,title,quantity_note,category,created_at) VALUES (?,?,?,?,?,?)',[id,listId,t,q,c,ctx.clock.now().toISOString()]);
        db.run('UPDATE shopping_list SET updated_at=? WHERE id=?',[ctx.clock.now().toISOString(),listId]);
        appendEvent(ctx,'organizer.shopping_item_added',listId,{itemId:id});
        return {ok:true as const,changed:true,id};
      });
    },
    setShoppingListStatus(listId: string, status: 'active' | 'completed' | 'archived') {
      return runCommand(db, () => {
        const r=db.run('UPDATE shopping_list SET status=?,updated_at=? WHERE id=?',[status,ctx.clock.now().toISOString(),listId]);
        if(!r.changes)return {ok:false as const,error:'not_found' as const};
        appendEvent(ctx,'organizer.shopping_list_status_changed',listId,{status});return {ok:true as const,changed:true,id:listId};
      });
    },
    removeShoppingItem(itemId: string) {
      return runCommand(db, () => {
        const item=db.first<{list_id:string}>('SELECT list_id FROM shopping_item WHERE id=?',[itemId]);
        if(!item)return {ok:false as const,error:'not_found' as const};
        db.run('DELETE FROM shopping_item WHERE id=?',[itemId]);db.run('UPDATE shopping_list SET updated_at=? WHERE id=?',[ctx.clock.now().toISOString(),item.list_id]);
        appendEvent(ctx,'organizer.shopping_item_removed',item.list_id,{itemId});return {ok:true as const,changed:true,id:itemId};
      });
    },
    setShoppingItemChecked(itemId: string, checked: boolean) {
      return runCommand(db, () => {
        const r=db.run('UPDATE shopping_item SET checked=?,checked_at=? WHERE id=?',[checked?1:0,checked?ctx.clock.now().toISOString():null,itemId]);
        if (!r.changes) return {ok:false as const,error:'not_found' as const};
        db.run('UPDATE shopping_list SET updated_at=? WHERE id=(SELECT list_id FROM shopping_item WHERE id=?)',[ctx.clock.now().toISOString(),itemId]);
        appendEvent(ctx,'organizer.shopping_item_checked',itemId,{checked});
        return {ok:true as const,changed:true,id:itemId};
      });
    },
    createHouseholdAsset(input: { label: string; category?: string; locationNote?: string; notes?: string }) {
      return runCommand(db, () => {
        const label=input.label.trim(), category=input.category?.trim()??'general', location=input.locationNote?.trim()??'', notes=input.notes?.trim()??'';
        if(!label||label.length>120||!category||category.length>60||location.length>120||notes.length>1500)return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO household_asset(id,label,category,location_note,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[id,label,category,location,notes,now,now]);
        appendEvent(ctx,'organizer.asset_created',id,{category});return {ok:true as const,changed:true,id};
      });
    },
    createMaintenanceSchedule(input: { assetId: string; title: string; intervalDays?: number; nextDueOn?: LocalDate }) {
      return runCommand(db, () => {
        const title=input.title.trim();if(!db.first('SELECT 1 FROM household_asset WHERE id=? AND archived=0',[input.assetId]))return {ok:false as const,error:'not_found' as const};
        if(!title||title.length>120||(input.intervalDays!==undefined&&(!Number.isInteger(input.intervalDays)||input.intervalDays<1||input.intervalDays>3650))||(input.nextDueOn!==undefined&&!isLocalDate(input.nextDueOn)))return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO maintenance_schedule(id,asset_id,title,interval_days,next_due_on,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[id,input.assetId,title,input.intervalDays??null,input.nextDueOn??null,now,now]);
        appendEvent(ctx,'organizer.maintenance_scheduled',id,{assetId:input.assetId});return {ok:true as const,changed:true,id};
      });
    },
    setMaintenanceEnabled(scheduleId: string, enabled: boolean) {
      return runCommand(db, () => {
        const r=db.run('UPDATE maintenance_schedule SET enabled=?,updated_at=? WHERE id=?',[enabled?1:0,ctx.clock.now().toISOString(),scheduleId]);
        if(!r.changes)return {ok:false as const,error:'not_found' as const};
        appendEvent(ctx,'organizer.maintenance_toggled',scheduleId,{enabled});return {ok:true as const,changed:true,id:scheduleId};
      });
    },
    archiveHouseholdAsset(assetId: string) {
      return runCommand(db, () => {
        const r=db.run('UPDATE household_asset SET archived=1,updated_at=? WHERE id=?',[ctx.clock.now().toISOString(),assetId]);
        if(!r.changes)return {ok:false as const,error:'not_found' as const};
        db.run('UPDATE maintenance_schedule SET enabled=0,updated_at=? WHERE asset_id=?',[ctx.clock.now().toISOString(),assetId]);
        appendEvent(ctx,'organizer.asset_archived',assetId);return {ok:true as const,changed:true,id:assetId};
      });
    },
    completeMaintenance(scheduleId: string, date: LocalDate, notes = '') {
      return runCommand(db, () => {
        if(!isLocalDate(date)||notes.length>1000)return invalid;
        const schedule=db.first<{interval_days:number|null;asset_id:string}>('SELECT interval_days,asset_id FROM maintenance_schedule WHERE id=? AND enabled=1',[scheduleId]);
        if(!schedule)return {ok:false as const,error:'not_found' as const};
        const id=ctx.newId(),next=schedule.interval_days?addDays(date,schedule.interval_days):null,now=ctx.clock.now().toISOString();
        db.run('INSERT INTO maintenance_log(id,schedule_id,completed_on,notes,created_at) VALUES (?,?,?,?,?)',[id,scheduleId,date,notes.trim(),now]);
        db.run('UPDATE maintenance_schedule SET last_done_on=?,next_due_on=?,updated_at=? WHERE id=?',[date,next,now,scheduleId]);
        appendEvent(ctx,'organizer.maintenance_completed',scheduleId,{assetId:schedule.asset_id,date,nextDueOn:next});
        return {ok:true as const,changed:true,id};
      });
    },
    addBook(input: { title: string; authors?: string[]; openLibraryKey?: string; isbn?: string; totalPages?: number; notes?: string }) {
      return runCommand(db, () => {
        const title=input.title.trim(),authors=(input.authors??[]).slice(0,12).map(a=>a.trim()).filter(Boolean);
        if(!title||title.length>200||authors.some(a=>a.length>100)||(input.totalPages!==undefined&&(!Number.isInteger(input.totalPages)||input.totalPages<1||input.totalPages>100000))||(input.openLibraryKey&&input.openLibraryKey.length>80)||(input.isbn&&input.isbn.length>20)||(input.notes?.length??0)>2000)return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO personal_book(id,title,authors_json,open_library_key,isbn,total_pages,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',[id,title,JSON.stringify(authors),input.openLibraryKey??null,input.isbn??null,input.totalPages??null,input.notes?.trim()??'',now,now]);
        appendEvent(ctx,'organizer.book_added',id,{title});return {ok:true as const,changed:true,id};
      });
    },
    setBookStatus(bookId: string, status: 'to_read' | 'reading' | 'paused' | 'completed' | 'abandoned') {
      return runCommand(db, () => {
        const r=db.run(`UPDATE personal_book SET status=?,completed_on=CASE WHEN ?='completed' THEN COALESCE(completed_on,?) WHEN ?<>'completed' THEN NULL ELSE completed_on END,updated_at=? WHERE id=?`,[status,status,today(ctx),status,ctx.clock.now().toISOString(),bookId]);
        if(!r.changes)return {ok:false as const,error:'not_found' as const};
        appendEvent(ctx,'organizer.book_status_changed',bookId,{status});return {ok:true as const,changed:true,id:bookId};
      });
    },
    logReading(input: { bookId: string; date: LocalDate; durationMinutes: number; pageFrom?: number; pageTo?: number; notes?: string }) {
      return runCommand(db, () => {
        const book=db.first<{current_page:number;total_pages:number|null;status:string}>('SELECT current_page,total_pages,status FROM personal_book WHERE id=?',[input.bookId]);
        if(!book)return {ok:false as const,error:'not_found' as const};
        if(!isLocalDate(input.date)||!Number.isInteger(input.durationMinutes)||input.durationMinutes<1||input.durationMinutes>1440||(input.pageFrom!==undefined&&(!Number.isInteger(input.pageFrom)||input.pageFrom<0||(book.total_pages!==null&&input.pageFrom>book.total_pages)))||(input.pageTo!==undefined&&(!Number.isInteger(input.pageTo)||input.pageTo<0))||(input.pageFrom!==undefined&&input.pageTo!==undefined&&input.pageTo<input.pageFrom)||(input.pageTo!==undefined&&input.pageTo<book.current_page)||(book.total_pages!==null&&input.pageTo!==undefined&&input.pageTo>book.total_pages)||(input.notes?.length??0)>1000)return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO book_reading_session(id,book_id,local_date,duration_minutes,page_from,page_to,notes,created_at) VALUES (?,?,?,?,?,?,?,?)',[id,input.bookId,input.date,input.durationMinutes,input.pageFrom??null,input.pageTo??null,input.notes?.trim()??'',now]);
        if(input.pageTo!==undefined){const completed=book.total_pages!==null&&input.pageTo>=book.total_pages;db.run('UPDATE personal_book SET current_page=?,status=?,started_on=COALESCE(started_on,?),completed_on=?,updated_at=? WHERE id=?',[input.pageTo,completed?'completed':'reading',input.date,completed?input.date:null,now,input.bookId]);}
        appendEvent(ctx,'organizer.reading_logged',input.bookId,{durationMinutes:input.durationMinutes,pageTo:input.pageTo??null});return {ok:true as const,changed:true,id};
      });
    },
    createSkill(input: { title: string; area?: string; description?: string; target?: string }) {
      return runCommand(db, () => {
        const title=input.title.trim(),area=input.area?.trim()??'personal';if(!title||title.length>120||!area||area.length>60||(input.description?.length??0)>1000||(input.target?.length??0)>300)return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO practical_skill(id,title,area,description,target,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[id,title,area,input.description?.trim()??'',input.target?.trim()??'',now,now]);
        appendEvent(ctx,'organizer.skill_created',id,{area});return {ok:true as const,changed:true,id};
      });
    },
    recordSkillPractice(input: { skillId: string; date: LocalDate; durationMinutes: number; reflection?: string; evidenceNote?: string; proficiency?: 'new'|'developing'|'confident'|'demonstrated' }) {
      return runCommand(db, () => {
        if(!db.first('SELECT 1 FROM practical_skill WHERE id=?',[input.skillId]))return {ok:false as const,error:'not_found' as const};
        if(!isLocalDate(input.date)||!Number.isInteger(input.durationMinutes)||input.durationMinutes<1||input.durationMinutes>1440||(input.reflection?.length??0)>1500||(input.evidenceNote?.length??0)>1000)return invalid;
        const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO skill_practice(id,skill_id,local_date,duration_minutes,reflection,evidence_note,created_at) VALUES (?,?,?,?,?,?,?)',[id,input.skillId,input.date,input.durationMinutes,input.reflection?.trim()??'',input.evidenceNote?.trim()??'',now]);
        if(input.proficiency)db.run('UPDATE practical_skill SET proficiency=?,updated_at=? WHERE id=?',[input.proficiency,now,input.skillId]);
        appendEvent(ctx,'organizer.skill_practiced',input.skillId,{durationMinutes:input.durationMinutes,proficiency:input.proficiency??null});return {ok:true as const,changed:true,id};
      });
    },
  };
}

export function organizerQueries(ctx: Context) {
  const { db }=ctx;
  return {
    eventsBetween(from: LocalDate, to: LocalDate) {
      if(!isLocalDate(from)||!isLocalDate(to)||to<from)return [];
      const maxDays=(Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/86400000;
      if(maxDays>366)return [];
      const rows=db.all<{id:string;title:string;description:string;event_type:string;local_date:string;start_minute:number;duration_minutes:number;all_day:number;location_label:string;recurrence:Recurrence;recurrence_until:string|null;status:string}>("SELECT * FROM calendar_event WHERE status<>'cancelled' AND local_date<=? AND (recurrence_until IS NULL OR recurrence_until>=?)",[to,from]);
      const out:Array<Record<string,unknown>>=[];
      for(let date=from;date<=to;date=addDays(date,1))for(const e of rows){if(!repeatsOn(e.local_date,date,e.recurrence,e.recurrence_until))continue;const exception=db.first<{exception_type:string}>('SELECT exception_type FROM calendar_event_exception WHERE event_id=? AND local_date=?',[e.id,date]);if(exception?.exception_type==='cancelled'||exception?.exception_type==='skipped')continue;out.push({...e,occursOn:date,occurrenceStatus:exception?.exception_type??e.status});}
      return out.sort((a,b)=>String(a.occursOn).localeCompare(String(b.occursOn))||Number(a.start_minute)-Number(b.start_minute));
    },
    upcomingBirthdays(from: LocalDate, days=30) {
      if(!isLocalDate(from)||!Number.isInteger(days)||days<0||days>366)return [];
      const contacts=db.all<{id:string;display_name:string;relationship_label:string;birthday_month:number;birthday_day:number;reminder_days_before:number}>('SELECT id,display_name,relationship_label,birthday_month,birthday_day,reminder_days_before FROM contact_reminder WHERE birthday_month IS NOT NULL');
      const end=addDays(from,days),out:Array<Record<string,unknown>>=[];
      for(const c of contacts){for(let year=Number(from.slice(0,4));year<=Number(end.slice(0,4));year++){const leap=c.birthday_month===2&&c.birthday_day===29&&!isLocalDate(`${year}-02-29`);const candidate=`${year}-${String(c.birthday_month).padStart(2,'0')}-${String(leap?28:c.birthday_day).padStart(2,'0')}`;if(!isLocalDate(candidate)||candidate<from||candidate>end)continue;out.push({...c,birthdayOn:candidate,remindOn:addDays(candidate,-c.reminder_days_before)});}}
      return out.sort((a,b)=>String(a.birthdayOn).localeCompare(String(b.birthdayOn)));
    },
    shoppingLists() { return db.all(`SELECT l.id,l.title,l.status,COUNT(i.id) AS itemCount,SUM(i.checked) AS checkedCount FROM shopping_list l LEFT JOIN shopping_item i ON i.list_id=l.id WHERE l.status<>'archived' GROUP BY l.id ORDER BY l.updated_at DESC`); },
    shoppingItems(listId: string) { return db.all('SELECT id,title,quantity_note AS quantityNote,category,checked,checked_at AS checkedAt FROM shopping_item WHERE list_id=? ORDER BY checked,category,title',[listId]); },
    maintenanceDue(onDate: LocalDate, limit=100) { if(!isLocalDate(onDate))return [];return db.all(`SELECT ms.id,ms.title,ms.next_due_on AS dueOn,ms.interval_days AS intervalDays,a.label AS assetLabel,a.location_note AS locationNote FROM maintenance_schedule ms JOIN household_asset a ON a.id=ms.asset_id WHERE ms.enabled=1 AND a.archived=0 AND ms.next_due_on IS NOT NULL AND ms.next_due_on<=? ORDER BY ms.next_due_on LIMIT ?`,[onDate,Math.max(1,Math.min(200,Math.trunc(limit)))]); },
    books(status?: string) { return status?db.all('SELECT * FROM personal_book WHERE status=? ORDER BY updated_at DESC',[status]):db.all('SELECT * FROM personal_book ORDER BY updated_at DESC'); },
    readingSummary(bookId: string) { return db.first(`SELECT COUNT(*) AS sessions,SUM(duration_minutes) AS minutes,MAX(local_date) AS lastReadOn,MAX(page_to) AS latestPageTo FROM book_reading_session WHERE book_id=?`,[bookId]); },
    skills() { return db.all(`SELECT s.id,s.title,s.area,s.proficiency,s.target,COUNT(p.id) AS practiceSessions,COALESCE(SUM(p.duration_minutes),0) AS practiceMinutes,MAX(p.local_date) AS lastPracticedOn FROM practical_skill s LEFT JOIN skill_practice p ON p.skill_id=s.id GROUP BY s.id ORDER BY s.updated_at DESC`); },
  };
}
