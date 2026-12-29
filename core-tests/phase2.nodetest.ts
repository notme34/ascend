import test from 'node:test';
import assert from 'node:assert/strict';
import { open, setup } from './helpers';
import { migrate, MIGRATIONS } from '../lib/core/core/migrations';
import { goalCommands, goalQueries } from '../lib/core/features/goals/goals';
import { learningCommands, learningQueries, nextReview } from '../lib/core/features/learning/learning';
import { knowledgeCommands, knowledgeQueries } from '../lib/core/features/knowledge/knowledge';
import { assistantCommands, assistantQueries, assistantService, localAssistantRules } from '../lib/core/features/assistant/assistant';
import { automationCommands, AutomationExecutor } from '../lib/core/features/automation/automation';
import { appendEvent } from '../lib/core/core/events';
import { searchCommands, searchQueries } from '../lib/core/features/search/search';
import { scenarioCommands, scenarioQueries, validateScenario } from '../lib/core/features/scenarios/scenarios';
import { dashboardCommands, dashboardQueries } from '../lib/core/features/dashboard/dashboard';
import { contextCommands, contextQueries } from '../lib/core/features/context/context';
import { diagnosticsCommands, diagnosticsQueries } from '../lib/core/features/diagnostics/diagnostics';
import { privacyCommands, privacyQueries } from '../lib/core/features/privacy/privacy';
import { OpenLibraryClient, FetchLike } from '../lib/core/core/integrations/open-library';
import { OpenMeteoClient } from '../lib/core/core/integrations/open-meteo';
import { OpenFoodFactsClient } from '../lib/core/core/integrations/open-food-facts';
import { workoutCommands } from '../lib/core/features/fitness/workouts';
import { privacyCommands } from '../lib/core/features/privacy/privacy';
import { organizerCommands, organizerQueries } from '../lib/core/features/organizer/organizer';

test('goal dependency graph rejects cycles and milestone completion respects prerequisites', async () => {
  const {ctx}=setup(); const c=goalCommands(ctx); const a=await c.create({title:'Learn TypeScript'}); const b=await c.create({title:'Build project'});
  assert.ok(a.ok&&b.ok); assert.deepEqual(await c.addDependency(b.id!,a.id!),{ok:true,changed:true,id:b.id});
  assert.deepEqual(await c.addDependency(a.id!,b.id!),{ok:false,error:'blocked'});
  const project=await c.createProject('ASCEND learning'); assert.ok(project.ok);
  const m1=await c.addMilestone(project.id!,'Understand types'); const m2=await c.addMilestone(project.id!,'Build core'); assert.ok(m1.ok&&m2.ok);
  await c.addMilestoneDependency(m2.id!,m1.id!);
  assert.deepEqual(await c.completeMilestone(m2.id!),{ok:false,error:'blocked'});
  await c.completeMilestone(m1.id!); assert.equal((await c.completeMilestone(m2.id!)).ok,true);
  assert.equal(goalQueries(ctx).graph(b.id!).dependsOn.length,1);
});

test('spaced repetition adjusts intervals according to recall quality', () => {
  assert.deepEqual(nextReview(0,0,2.5,5),{intervalDays:1,repetitions:1,easeFactor:2.6});
  assert.deepEqual(nextReview(6,2,2.5,2),{intervalDays:1,repetitions:0,easeFactor:2.18});
  assert.throws(()=>nextReview(1,1,2.5,9));
});

test('learning module logs sessions and reviews cards with local due dates', async () => {
  const {ctx}=setup(); const c=learningCommands(ctx); const s=await c.createSubject('Physics'); assert.ok(s.ok);
  const t=await c.createTopic(s.id!,'Reflection'); assert.ok(t.ok);
  const card=await c.createCard(t.id!,'What is reflection?','The return of a wave at a boundary.','2026-12-23'); assert.ok(card.ok);
  const reviewed=await c.reviewCard(card.id!,5); assert.ok(reviewed.ok);
  assert.equal(learningQueries(ctx).dueCards('2026-12-24').length,1);
  assert.equal((await c.logSession(s.id!,t.id!,45)).ok,true);
  assert.equal(learningQueries(ctx).recentSessions().length,1);
});

test('knowledge notes support tags and bidirectional relation queries', async () => {
  const {ctx}=setup(); const c=knowledgeCommands(ctx); const a=await c.saveNote({title:'Physics notes',body:'Reflection and refraction'}); const b=await c.saveNote({title:'Revision plan'}); assert.ok(a.ok&&b.ok);
  await c.addTag(a.id!,'science'); await c.linkNotes(a.id!,b.id!,'supports');
  assert.ok(String((knowledgeQueries(ctx).note(a.id!) as {tags:string}).tags).includes('science'));
  assert.equal(knowledgeQueries(ctx).connections(b.id!)[0]!.direction,'incoming');
});

test('schema 8 preserves legacy journal notes without inventing a local date', () => {
  const {db,close}=open();
  migrate(db,MIGRATIONS.slice(0,7));
  db.run("INSERT INTO knowledge_note(id,title,body,note_type,pinned,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",['legacy-journal','Old entry','Existing text','journal',0,'2026-12-22T22:30:00.000Z','2026-12-22T22:30:00.000Z']);
  migrate(db);
  const row=db.first<{title:string;local_date:string|null}>('SELECT title,local_date FROM knowledge_note WHERE id=?',['legacy-journal']);
  assert.equal(row?.title,'Old entry');
  assert.equal(row?.local_date,null);
  assert.equal(db.first<{user_version:number}>('PRAGMA user_version')!.user_version,8);
  close();
});

test('journal notes keep an explicit local date and can be queried by date range', async () => {
  const {ctx}=setup(); const c=knowledgeCommands(ctx);
  const journal=await c.saveNote({title:'A busy school day',body:'Today I worked on my project.',type:'journal',localDate:'2026-12-20'});
  assert.ok(journal.ok);
  assert.equal((knowledgeQueries(ctx).note(journal.id!) as {local_date:string}).local_date,'2026-12-20');
  assert.equal(knowledgeQueries(ctx).journalsBetween('2026-12-19','2026-12-21').length,1);
  assert.deepEqual(await c.updateNote(journal.id!,{localDate:'2026-12-21'}),{ok:true,changed:true,id:journal.id});
  assert.equal(knowledgeQueries(ctx).journalsBetween('2026-12-21','2026-12-21').length,1);
  const ordinary=await c.saveNote({title:'Quick note'}); assert.ok(ordinary.ok);
  assert.deepEqual(await c.updateNote(ordinary.id!,{localDate:'2026-12-21'}),{ok:false,error:'invalid'});
});

test('assistant memory is excluded until approved and respects local-only scope', async () => {
  const {ctx}=setup(); const c=assistantCommands(ctx);
  await c.saveMemory({key:'preferred_planning',kind:'preference',content:'I prefer short planning sessions',approved:false});
  assert.equal(assistantQueries(ctx).approvedMemories().length,0);
  await c.approveMemory('preferred_planning',true);
  assert.equal(assistantQueries(ctx).approvedMemories('short').length,1);
  await c.saveMemory({key:'online_only',kind:'workflow',content:'Test workflow',approved:true,consentScope:'online_allowed'});
  assert.equal(assistantQueries(ctx).approvedMemories().length,1);
  assert.equal(assistantQueries(ctx).approvedMemories(undefined,true).length,0);
  await privacyCommands(ctx).setConsent('ai.remote_context',true,'Allow these approved memories for remote AI');
  assert.equal(assistantQueries(ctx).approvedMemories(undefined,true).length,1);
  assert.equal(localAssistantRules({task:'plan',userMessage:'Plan my day',context:{}}).requiresApproval,true);
});

test('automation proposes safe actions and requires explicit approval', async () => {
  const {ctx}=setup(); const c=automationCommands(ctx); const rule=await c.createRule({title:'After goal progress',triggerEvent:'goal.progress_changed',action:{type:'suggest_plan_change',description:'Review the next milestone'}}); assert.ok(rule.ok);
  await c.enableRule(rule.id!,true); const eventSeq=appendEvent(ctx,'goal.progress_changed','goal-1',{progress:50});
  await c.evaluateEvent(eventSeq);
  const run=ctx.db.first<{id:string;status:string}>('SELECT id,status FROM automation_run'); assert.equal(run?.status,'proposed');
  const calls:string[]=[]; const executor:AutomationExecutor={execute:async (_action,key)=>{calls.push(key);return {ok:true,result:{done:true}};}};
  await c.approveRun(run!.id,false,executor); assert.equal(calls.length,0);
  const event2=appendEvent(ctx,'goal.progress_changed','goal-1',{progress:60}); await c.evaluateEvent(event2);
  const run2=ctx.db.first<{id:string}>('SELECT id FROM automation_run WHERE status=\'proposed\'');
  await c.approveRun(run2!.id,true,executor); assert.equal(calls.length,1);
  assert.equal(ctx.db.first<{n:number}>("SELECT COUNT(*) AS n FROM automation_run WHERE status='completed'")!.n,1);
});

test('universal search indexes notes, goals and projects locally', async () => {
  const {ctx}=setup(); const goals=goalCommands(ctx); await goals.create({title:'Learn astronomy'}); await goals.createProject('Science fair');
  await knowledgeCommands(ctx).saveNote({title:'Astronomy notebook',body:'Stars and planets'});
  const index=searchCommands(ctx); const count=index.reindexAll(); assert.ok(count>=3);
  assert.ok(searchQueries(ctx).search('astronomy').length>=2);
  assert.equal(searchQueries(ctx).timeline(10).length>=2,true);
});

test('scenario validator detects invalid fields and locked overlap', async () => {
  const {ctx}=setup(); const c=scenarioCommands(ctx); const scenario=await c.create('Two possible days','2026-12-24'); assert.ok(scenario.ok);
  assert.deepEqual(validateScenario([{sourceType:'task',title:'A',startMinute:60,durationMinutes:60,priority:1,locked:true},{sourceType:'task',title:'B',startMinute:90,durationMinutes:30,priority:1,locked:true}]),['Locked items overlap: A / B']);
  await c.replaceItems(scenario.id!,[{sourceType:'task',title:'Study',startMinute:60,durationMinutes:45,priority:1}]);
  assert.equal(scenarioQueries(ctx).compare(scenario.id!)?.items.length,1);
});

test('dashboard, context and diagnostic read models work without precise-location storage', async () => {
  const {ctx}=setup(); await dashboardCommands(ctx).installDefaults(); assert.ok(dashboardQueries(ctx).layout().length>=8);
  const places=contextCommands(ctx); const place=await places.createPlace('Home','home'); assert.ok(place.ok); await places.setPlaceEnabled(place.id!,true);
  assert.equal(contextQueries(ctx).places()[0]!.label,'Home');
  await diagnosticsCommands(ctx).record('planner','build_ms',12.5,'ms');
  assert.equal(diagnosticsQueries(ctx).recentMetrics().length,1);
  assert.equal(diagnosticsQueries(ctx).health().find(x=>x.component==='sqlite')?.status,'ok');
  const tableNames=ctx.db.all<{name:string}>("SELECT name FROM sqlite_master WHERE type='table'").map(x=>x.name);
  assert.equal(tableNames.includes('context_coordinates'),false);
});

test('privacy consent, audit and handler-based compensating undo are recorded', async () => {
  const {ctx}=setup(); const c=privacyCommands(ctx); await c.setConsent('ai.remote_context',false,'Keep data local');
  assert.equal(privacyQueries(ctx).consents()[0]!.granted,0);
  c.audit('read','note','note-1','denied'); assert.equal(privacyQueries(ctx).audit().length,1);
  const entry=await c.createUndoEntry({actionType:'sample',aggregateId:'x',before:{value:1},after:{value:2}}); assert.ok(entry.ok);
  let value=2; const r=await c.undo(entry.id!,[{type:'sample',compensate:async(_id,before)=>{value=(before as {value:number}).value;return {ok:true};}}]);
  assert.equal(r.ok,true); assert.equal(value,1);
});

test('Open Library adapter validates query and maps API response', async () => {
  const calls:string[]=[]; const client=new OpenLibraryClient(async (url)=>{calls.push(url);return {ok:true,status:200,headers:{get:()=>null},json:async()=>({docs:[{title:'A Book',author_name:['A. Writer'],first_publish_year:2001,key:'/works/OL1W'}]})};});
  const results=await client.search('offline first',5); assert.equal(results[0]!.title,'A Book'); assert.ok(calls[0]!.includes('search.json'));
  await assert.rejects(()=>client.search(' '.repeat(181)));
});


test('goal can track linked tasks and completed workouts without mixing their ledgers', async () => {
  const {ctx}=setup(); const goals=goalCommands(ctx); const goal=await goals.create({title:'Build a learning habit'}); assert.ok(goal.ok);
  const workout=await workoutCommands(ctx).create('Mobility session','2026-12-23'); assert.ok(workout.ok);
  await workoutCommands(ctx).addExercise(workout.id!,'Gentle mobility', {durationSeconds:300});
  await goals.linkItem(goal.id!,'workout',workout.id!,2);
  assert.equal((goalQueries(ctx).linkedItems(goal.id!) as unknown[]).length,1);
  await workoutCommands(ctx).complete(workout.id!);
  assert.equal((await goals.syncLinkedProgress(goal.id!)).ok,true);
  assert.equal((goalQueries(ctx).list('completed')[0] as {progress:number}).progress,100);
});

test('universal search refreshes its index automatically after domain events', async () => {
  const {ctx}=setup(); const index=searchCommands(ctx); index.reindexAll();
  await knowledgeCommands(ctx).saveNote({title:'Offline search note',body:'Freshly indexed without manual rebuild'});
  assert.equal(searchQueries(ctx).search('Freshly indexed').length,1);
});

test('Open-Meteo adapter validates explicit coordinates and maps hourly forecasts', async () => {
  let requested='';
  const fetcher: FetchLike=async (url)=>{requested=url;return {ok:true,status:200,headers:{get:()=>null},json:async()=>({hourly:{time:['2026-12-23T09:00'],temperature_2m:[27],precipitation_probability:[20],precipitation:[0],wind_speed_10m:[8],weather_code:[1]}})};};
  const forecast=await new OpenMeteoClient(fetcher).forecast(-17.8,31.0,1);
  assert.equal(forecast[0]!.temperatureC,27); assert.ok(requested.includes('latitude=-17.8'));
  await assert.rejects(()=>new OpenMeteoClient(fetcher).forecast(91,0));
});

test('Open Food Facts adapter uses v3, a declared User-Agent, and labels community data', async () => {
  let requested=''; let agent=''; let calls=0; const {ctx}=setup();
  const fetcher: FetchLike=async (url,init)=>{calls++;requested=url;agent=init?.headers?.['User-Agent']??'';return {ok:true,status:200,headers:{get:()=>null},json:async()=>({status:'success',product:{code:'12345678',product_name:'Oat cereal',brands:'Example',ingredients_text:'Oats',allergens:'',nutriments:{energy_kcal_100g:370}}})};};
  const client=new OpenFoodFactsClient(fetcher,'ASCEND/0.2 (developer@example.com)',ctx.db,()=>new Date('2026-12-23T10:00:00Z'));
  const product=await client.getByBarcode('12345678');
  assert.equal(product?.name,'Oat cereal'); assert.equal(product?.dataQuality,'community_submitted_unverified');
  assert.ok(requested.includes('/api/v3/product/')); assert.equal(agent,'ASCEND/0.2 (developer@example.com)');
  await client.getByBarcode('12345678'); assert.equal(calls,1);
  await assert.rejects(()=>client.getByBarcode('abc'));
});


test('personal organiser handles recurring calendar entries, birthdays and shopping lists', async () => {
  const {ctx}=setup(); const c=organizerCommands(ctx);
  const event=await c.createEvent({title:'Weekly study review',type:'personal',date:'2026-12-23',startMinute:600,durationMinutes:45,recurrence:'weekly'}); assert.ok(event.ok);
  assert.equal(organizerQueries(ctx).eventsBetween('2026-12-23','2026-12-30').length,2);
  await c.setOccurrenceStatus(event.id!,'2026-12-30','skipped');
  assert.equal(organizerQueries(ctx).eventsBetween('2026-12-23','2026-12-30').length,1);
  const birthday=await c.addBirthdayReminder({displayName:'Auntie',relationship:'Family',month:12,day:25,daysBefore:2});assert.ok(birthday.ok);
  assert.equal(organizerQueries(ctx).upcomingBirthdays('2026-12-23',5)[0]!.remindOn,'2026-12-23');
  assert.equal((await c.addBirthdayReminder({displayName:'Impossible date',month:4,day:31})).ok,false);
  const list=await c.createShoppingList('Home supplies');assert.ok(list.ok);
  const item=await c.addShoppingItem(list.id!,'Light bulbs','2 pack','household');assert.ok(item.ok);
  await c.setShoppingItemChecked(item.id!,true);
  assert.equal((organizerQueries(ctx).shoppingLists()[0] as {checkedCount:number}).checkedCount,1);
});

test('organiser records household maintenance, reading progress and practical skill practice', async () => {
  const {ctx}=setup();const c=organizerCommands(ctx);
  const asset=await c.createHouseholdAsset({label:'Bicycle',category:'equipment'});assert.ok(asset.ok);
  const schedule=await c.createMaintenanceSchedule({assetId:asset.id!,title:'General check',intervalDays:30});assert.ok(schedule.ok);
  await c.completeMaintenance(schedule.id!,'2026-12-23');
  assert.equal((organizerQueries(ctx).maintenanceDue('2027-01-22')[0] as {dueOn:string}).dueOn,'2027-01-22');
  const book=await c.addBook({title:'A Practical Book',authors:['A Writer'],totalPages:100});assert.ok(book.ok);
  await c.logReading({bookId:book.id!,date:'2026-12-23',durationMinutes:30,pageFrom:1,pageTo:25});
  assert.equal((organizerQueries(ctx).books('reading')[0] as {current_page:number}).current_page,25);
  const skill=await c.createSkill({title:'Basic programming',area:'learning',target:'Build a small application'});assert.ok(skill.ok);
  await c.recordSkillPractice({skillId:skill.id!,date:'2026-12-23',durationMinutes:40,proficiency:'developing',evidenceNote:'Built a working exercise'});
  assert.equal((organizerQueries(ctx).skills()[0] as {practiceMinutes:number}).practiceMinutes,40);
});


test('assistant uses local context by default and remote context only after consent', async () => {
  const {ctx}=setup(); await goalCommands(ctx).create({title:'Finish a programming project'});
  const a=assistantCommands(ctx);
  await a.saveMemory({key:'private_pref',kind:'preference',content:'Prefer local-first planning',approved:true,consentScope:'local_only'});
  await a.saveMemory({key:'remote_pref',kind:'preference',content:'Prefer concise responses',approved:true,consentScope:'online_allowed'});
  let localCalls=0,remoteCalls=0; let remoteTypes:string[]=[];
  const local={id:'local',mode:'on_device' as const,isAvailable:async()=>true,generate:async(req:{context:Array<{type:string}>})=>{localCalls++;assert.ok(req.context.some(x=>x.type==='active_goal'));return {text:'Local plan draft'};}};
  const remote={id:'remote',mode:'remote' as const,isAvailable:async()=>true,generate:async(req:{context:Array<{type:string}>})=>{remoteCalls++;remoteTypes=req.context.map(x=>x.type);return {text:'Remote response'};}};
  const service=assistantService(ctx,{local,remote});
  const localResult=await service.respond({task:'plan',userMessage:'Plan my work'});assert.equal(localResult.source,'local_model');assert.equal(localCalls,1);
  const blockedRemote=await service.respond({task:'general',userMessage:'How do I keep responses concise?',requestRemote:true});assert.equal(blockedRemote.source,'local_model');assert.equal(remoteCalls,0);
  await privacyCommands(ctx).setConsent('ai.remote_context',true,'Permit approved memories only');
  const remoteResult=await service.respond({task:'general',userMessage:'How do I keep responses concise?',requestRemote:true});
  assert.equal(remoteResult.source,'remote_model');assert.equal(remoteCalls,1);assert.deepEqual(remoteTypes,['online_approved_memory']);
});
