'use strict';
// أحداث التقويم: قاعدة بيانات محلية + مزامنة مع Google Calendar (لو متظبط) + تذكيرات واتساب قبل الحدث.
// الحدث بيتحفظ محليًا الأول، فلو Google وقع مفيش حاجة بتضيع وبيتعاد المزامنة تلقائيًا.
const db = require('../core/db');
const log = require('../core/logger');
const cfg = require('../config/study');
const gcal = require('./gcal');
const reminders = require('./reminders');
const T = require('./timeparse');

const nowTs = () => Math.floor(Date.now() / 1000);
const TYPE_AR = { exam: 'امتحان', quiz: 'كويز', assignment: 'تسليم', lecture: 'محاضرة', section: 'سكشن', other: 'ميعاد' };
const TYPES = Object.keys(TYPE_AR);

const row = (id) => db.get('SELECT * FROM calendar_events WHERE id = ?', id);
const typeOf = (t) => (TYPES.includes(t) ? t : 'other');
const durationOf = (type) => (cfg.calendar.durationMin[type] || cfg.calendar.durationMin.other) * 60;

function toGcalShape(ev) {
  const where = ev.source_group ? db.get('SELECT name FROM watched_groups WHERE jid = ?', ev.source_group)?.name : '';
  return {
    id: ev.id, title: ev.title, allDay: !!ev.all_day, startTs: ev.start_ts, endTs: ev.end_ts,
    description: [where ? `من جروب: ${where}` : '', ev.source_text ? `الرسالة: ${ev.source_text}` : '', 'اتضاف بواسطة ليندو'].filter(Boolean).join('\n'),
  };
}

// مزامنة حدث (محلي -> Google). مبترميش خطأ: بترجّع النتيجة
async function syncToGcal(id) {
  const ev = row(id);
  if (!ev || ev.status !== 'active') return { synced: false, reason: 'inactive' };
  if (!gcal.configured()) return { synced: false, reason: 'not_configured' };
  try {
    if (ev.gcal_id) await gcal.patch(ev.gcal_id, toGcalShape(ev));
    else db.run('UPDATE calendar_events SET gcal_id = ? WHERE id = ?', await gcal.insert(toGcalShape(ev)), id);
    db.run('UPDATE calendar_events SET sync_error = NULL WHERE id = ?', id);
    return { synced: true };
  } catch (e) {
    db.run('UPDATE calendar_events SET sync_error = ? WHERE id = ?', String(e.message).slice(0, 200), id);
    log.warn(`مزامنة الحدث #${id} فشلت: ${e.message}`);
    return { synced: false, reason: 'error', error: e.message };
  }
}

async function create({ title, type = 'other', startTs, endTs, allDay = false, groupJid = null, msgId = null, sourceText = null, confidence = null, course = null, status = 'active', pendingAction = null }) {
  type = typeOf(type);
  const end = allDay ? startTs + 86400 : (endTs || startTs + durationOf(type));
  const r = db.run(
    `INSERT INTO calendar_events (title, start_ts, end_ts, updated_ts, created_ts, source_group, source_msg, type, status, course, all_day, confidence, source_text, pending_action)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    String(title).slice(0, 200), startTs, end, nowTs(), nowTs(), groupJid, msgId, type, status, course, allDay ? 1 : 0, confidence,
    sourceText ? String(sourceText).slice(0, 400) : null, pendingAction ? JSON.stringify(pendingAction) : null);
  const id = Number(r.lastInsertRowid);
  if (status !== 'active') return { id, synced: false, reason: 'pending' };
  reminders.syncForEvent(row(id));
  return { id, ...(await syncToGcal(id)) };
}

async function update(id, changes) {
  const ev = row(id);
  if (!ev || ev.status !== 'active') return { ok: false, reason: 'not_found' };
  const before = { ...ev };
  const startTs = changes.startTs ?? ev.start_ts;
  const allDay = changes.allDay ?? !!ev.all_day;
  const type = typeOf(changes.type ?? ev.type);
  const endTs = changes.endTs ?? (changes.startTs !== undefined || changes.allDay !== undefined
    ? (allDay ? startTs + 86400 : startTs + (ev.end_ts - ev.start_ts > 0 && !ev.all_day ? ev.end_ts - ev.start_ts : durationOf(type)))
    : ev.end_ts);
  db.run('UPDATE calendar_events SET title = ?, start_ts = ?, end_ts = ?, all_day = ?, type = ?, updated_ts = ? WHERE id = ?',
    String(changes.title ?? ev.title).slice(0, 200), startTs, endTs, allDay ? 1 : 0, type, nowTs(), id);
  reminders.syncForEvent(row(id));
  return { ok: true, before, after: row(id), ...(await syncToGcal(id)) };
}

async function cancel(id) {
  const ev = row(id);
  if (!ev || !['active', 'pending'].includes(ev.status)) return { ok: false, reason: 'not_found' };
  db.run("UPDATE calendar_events SET status = 'cancelled', updated_ts = ? WHERE id = ?", nowTs(), id);
  reminders.removeForEvent(id);
  let synced = true; let error;
  if (ev.gcal_id && gcal.configured()) {
    try { await gcal.remove(ev.gcal_id); } catch (e) { synced = false; error = e.message; log.warn(`حذف الحدث #${id} من Google فشل: ${e.message}`); }
  }
  return { ok: true, event: ev, synced, error };
}

// pending -> active (الحدث المحتمل اتأكد)
async function confirmPending(id) {
  const p = row(id);
  if (!p || p.status !== 'pending') return { ok: false, reason: 'not_found' };
  const action = p.pending_action ? JSON.parse(p.pending_action) : { action: 'create' };
  if (action.action === 'update' && action.targetId) {
    db.run("UPDATE calendar_events SET status = 'done' WHERE id = ?", id);
    const r = await update(action.targetId, action.changes || {});
    return { ok: r.ok, kind: 'update', ...r };
  }
  if (action.action === 'cancel' && action.targetId) {
    db.run("UPDATE calendar_events SET status = 'done' WHERE id = ?", id);
    const r = await cancel(action.targetId);
    return { ok: r.ok, kind: 'cancel', ...r };
  }
  db.run("UPDATE calendar_events SET status = 'active', pending_action = NULL, updated_ts = ? WHERE id = ?", nowTs(), id);
  reminders.syncForEvent(row(id));
  return { ok: true, kind: 'create', id, after: row(id), ...(await syncToGcal(id)) };
}

function rejectPending(id) {
  const p = row(id);
  if (!p || p.status !== 'pending') return false;
  db.run("UPDATE calendar_events SET status = 'rejected' WHERE id = ?", id);
  return true;
}

const listPending = () => db.all("SELECT * FROM calendar_events WHERE status = 'pending' ORDER BY id");
const listUpcoming = (fromTs = nowTs() - 3600, toTs = nowTs() + 90 * 86400) => db.all(
  "SELECT * FROM calendar_events WHERE status = 'active' AND start_ts >= ? AND start_ts <= ? ORDER BY start_ts", fromTs, toTs);
const candidatesFor = (groupJid, limit = 15) => db.all(
  "SELECT id, title, type, start_ts, all_day FROM calendar_events WHERE status = 'active' AND source_group = ? AND start_ts >= ? ORDER BY start_ts LIMIT ?", groupJid, nowTs() - 86400, limit);

// بيعيد مزامنة اللي ما اتزامنش (Google كان واقع أو لسه متظبطش)
async function syncUnsynced(max = 5) {
  if (!gcal.configured()) return 0;
  const rows = db.all("SELECT id FROM calendar_events WHERE status = 'active' AND gcal_id IS NULL AND start_ts > ? ORDER BY id LIMIT ?", nowTs() - 86400, max);
  let n = 0;
  for (const r of rows) if ((await syncToGcal(r.id)).synced) n++;
  return n;
}

function expirePending(now = nowTs()) {
  const cutoff = now - cfg.calendar.pendingTtlHours * 3600;
  return Number(db.run("UPDATE calendar_events SET status = 'expired' WHERE status = 'pending' AND created_ts < ?", cutoff).changes);
}

// when الجديد + الحدث القديم => ميعاد جديد. "اتأجل لبكرة" بيحافظ على الساعة، و"اتقدم الساعة 3" بيحافظ على اليوم
function resolveChange(old, when, ref) {
  if (!when || typeof when !== 'object') return { error: 'no_when' };
  const hasDate = !!(when.date || when.relative);
  const hasTime = when.time && when.time.hour !== undefined && when.time.hour !== null && when.time.hour !== '';
  const o = T.parts(old.start_ts);
  if (!hasDate && hasTime) {
    const w = { ...when, date: { kind: 'absolute', day: o.d, month: o.m, year: o.y } };
    return T.resolveWhen(w, { ref: Math.min(ref, old.start_ts - 1), mode: 'event' });
  }
  const r = T.resolveWhen(when, { ref, mode: 'event' });
  if (r.error) return r;
  if (r.allDay && !hasTime && !old.all_day) { // تاريخ بس: نحتفظ بساعة الحدث القديم
    const n = T.parts(r.ts);
    return { ts: T.toTs(n.y, n.m, n.d, o.h, o.min), allDay: false, ambiguous: false };
  }
  return r;
}

const line = (ev, now = nowTs()) => `${TYPE_AR[ev.type] || 'ميعاد'}: ${ev.title} — ${T.describe(ev.start_ts, now, !!ev.all_day)}`;

module.exports = { resolveChange, create, update, cancel, confirmPending, rejectPending, listPending, listUpcoming, candidatesFor, syncUnsynced, syncToGcal, expirePending, row, line, TYPE_AR, TYPES };
