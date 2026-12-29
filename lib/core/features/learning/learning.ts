import { isLocalDate } from '../../core/dates';
import { addDays } from '../../core/dates';
import { appendEvent, Context, runCommand, today } from '../../core/events';
const invalid={ok:false as const,error:'invalid' as const};
export function nextReview(interval:number,repetitions:number,ease:number,quality:number) {
  if(!Number.isInteger(quality)||quality<0||quality>5) throw new Error('quality must be 0..5');
  let e=Math.max(1.3,Math.min(3,ease + (0.1-(5-quality)*(0.08+(5-quality)*0.02))));
  let r=quality<3?0:repetitions+1;
  let i=quality<3?1:r===1?1:r===2?6:Math.max(1,Math.round(interval*e));
  return {intervalDays:i,repetitions:r,easeFactor:Number(e.toFixed(2))};
}
export function learningCommands(ctx: Context) {
 const {db}=ctx;
 return {
  createSubject(title:string,description='') {return runCommand(db,()=>{const t=title.trim();if(!t||t.length>100)return invalid;const id=ctx.newId();db.run('INSERT INTO study_subject(id,title,description,created_at) VALUES (?,?,?,?)',[id,t,description.trim(),ctx.clock.now().toISOString()]);appendEvent(ctx,'learning.subject_created',id,{title:t});return {ok:true as const,changed:true,id};});},
  createTopic(subjectId:string,title:string,targetDate?:string) {return runCommand(db,()=>{const t=title.trim();if(!t||t.length>140||!db.first('SELECT 1 FROM study_subject WHERE id=?',[subjectId])||(targetDate!==undefined&&!isLocalDate(targetDate)))return invalid;const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run('INSERT INTO study_topic(id,subject_id,title,target_date,created_at,updated_at) VALUES (?,?,?,?,?,?)',[id,subjectId,t,targetDate??null,now,now]);appendEvent(ctx,'learning.topic_created',id,{subjectId,title:t});return {ok:true as const,changed:true,id};});},
  createCard(topicId:string,prompt:string,answer:string,dueOn:string) {return runCommand(db,()=>{const p=prompt.trim(),a=answer.trim();if(!p||!a||p.length>1000||a.length>3000||!isLocalDate(dueOn)||!db.first('SELECT 1 FROM study_topic WHERE id=?',[topicId]))return invalid;const id=ctx.newId();db.run('INSERT INTO study_card(id,topic_id,prompt,answer,due_on,created_at) VALUES (?,?,?,?,?,?)',[id,topicId,p,a,dueOn,ctx.clock.now().toISOString()]);appendEvent(ctx,'learning.card_created',id,{topicId});return {ok:true as const,changed:true,id};});},
  reviewCard(cardId:string,quality:number) {return runCommand(db,()=>{if(!Number.isInteger(quality)||quality<0||quality>5)return invalid;const card=db.first<{interval_days:number;repetitions:number;ease_factor:number;topic_id:string}>(`SELECT interval_days,repetitions,ease_factor,topic_id FROM study_card WHERE id=?`,[cardId]);if(!card)return {ok:false as const,error:'not_found' as const};const next=nextReview(card.interval_days,card.repetitions,card.ease_factor,quality);const now=ctx.clock.now();const reviewId=ctx.newId();db.run('INSERT INTO study_review(id,card_id,quality,reviewed_at,previous_interval_days,next_interval_days) VALUES (?,?,?,?,?,?)',[reviewId,cardId,quality,now.toISOString(),card.interval_days,next.intervalDays]);db.run('UPDATE study_card SET interval_days=?,repetitions=?,ease_factor=?,due_on=?,last_reviewed_at=? WHERE id=?',[next.intervalDays,next.repetitions,next.easeFactor,addDays(today(ctx),next.intervalDays),now.toISOString(),cardId]);appendEvent(ctx,'learning.card_reviewed',cardId,{quality,...next});return {ok:true as const,changed:true,id:reviewId};});},
  logSession(subjectId:string,topicId:string|undefined,durationMinutes:number,method='study',notes='') {return runCommand(db,()=>{if(!Number.isInteger(durationMinutes)||durationMinutes<1||durationMinutes>1440||!db.first('SELECT 1 FROM study_subject WHERE id=?',[subjectId])||(topicId&&!db.first('SELECT 1 FROM study_topic WHERE id=? AND subject_id=?',[topicId,subjectId])))return invalid;const id=ctx.newId(),now=ctx.clock.now().toISOString();db.run(`INSERT INTO study_session(id,subject_id,topic_id,started_at,ended_at,duration_minutes,method,notes,status) VALUES (?,?,?,?,?,?,?,?, 'completed')`,[id,subjectId,topicId??null,now,now,durationMinutes,method.slice(0,40),notes.slice(0,1000)]);appendEvent(ctx,'learning.session_logged',id,{subjectId,topicId:topicId??null,durationMinutes});return {ok:true as const,changed:true,id};});},
 };
}
export function learningQueries(ctx:Context){return {
 dueCards(onDate:string){if(!isLocalDate(onDate))return [];return ctx.db.all(`SELECT c.id,c.prompt,c.topic_id AS topicId,t.title AS topicTitle,s.title AS subjectTitle FROM study_card c JOIN study_topic t ON t.id=c.topic_id JOIN study_subject s ON s.id=t.subject_id WHERE c.due_on<=? AND s.archived=0 ORDER BY c.due_on,t.title`,[onDate]);},
 subjectProgress(subjectId:string){return ctx.db.first(`SELECT COUNT(*) AS totalTopics,SUM(status='mastered') AS masteredTopics,COALESCE(AVG(confidence),0) AS averageConfidence FROM study_topic WHERE subject_id=?`,[subjectId]);},
 recentSessions(limit=30){return ctx.db.all(`SELECT ss.*,s.title AS subjectTitle,t.title AS topicTitle FROM study_session ss JOIN study_subject s ON s.id=ss.subject_id LEFT JOIN study_topic t ON t.id=ss.topic_id ORDER BY started_at DESC LIMIT ?`,[Math.max(1,Math.min(100,Math.trunc(limit)))]);},
};}
