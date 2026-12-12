'use strict';
// أحداث التقويم: قاعدة بيانات محلية + مزامنة ثنائية مع Google Calendar (لو متظبط) + تذكيرات واتساب قبل الحدث.
// - أحداث ليندو (origin=bot): بتتعمل وتتعدّل وتتحذف تلقائيًا بحسب الثقة.
// - أحداث إنت ضفتها بإيدك على الكالندر (origin=external): البوت بيقراها ويعتبرها موجودة (منع التكرار)، ومبيعدّلهاش ولا يمسحها إلا بموافقتك.
const db = require('../core/db');
const log = require('../core/logger');
const cfg = require('../config/study');
const groups = require('./groups');
const gcal = require('./gcal');
const reminders = require('./reminders');
const T = require('./timeparse');

const nowTs = () => Math.floor(Date.now() / 1000);
const TYPE_AR = { exam: 'امتحان', quiz: 'كويز', assignment: 'تسليم', lecture: 'محاضرة', section: 'سكشن', other: 'ميعاد' };
const TYPES = Object.keys(TYPE_AR);

const row = (id) => db.get('SELECT * FROM calendar_events WHERE id = ?', id);
const typeOf = (t) => (TYPES.includes(t) ? t : 'other');
const durationOf = (type) => (cfg.calendar.durationMin[type] || cfg.calendar.durationMin.other) * 60;

// ---------- تشابه الأحداث (لمنع التكرار) ----------
const KIND_WORDS = {
  exam: ['exam', 'exams', 'midterm', 'mid', 'final', 'finals', 'test', 'امتحان', 'امتحانات', 'ميدتيرم', 'ميد', 'فاينل', 'اختبار'],
  quiz: ['quiz', 'quizzes', 'كويز'],
  assignment: ['assignment', 'assign', 'deadline', 'تسليم', 'اسايمنت', 'اسنمنت', 'تكليف', 'واجب'],
  lecture: ['lecture', 'lec', 'محاضره'],
  section: ['section', 'sec', 'lab', 'سكشن', 'سيكشن', 'لاب'],
};
const STOP = new Set(['the', 'of', 'and', 'for', 'in', 'at', 'to', 'a', 'an', 'review', 'r', 'ال', 'في', 'على', 'من', 'بتاع', 'بتاعه', 'ميعاد', 'موعد', 'نهائي', 'نصفي']);
const nrm = (s) => groups.normName(String(s || '').replace(/[^\p{L}\p{N}\s]/gu, ' '));
const toks = (s) => nrm(s).split(' ').map((t) => t.replace(/^ال/, '')).filter(Boolean);

function kindOfTitle(title) {
  const t = toks(title);
  for (const [k, words] of Object.entries(KIND_WORDS)) if (t.some((x) => words.includes(x))) return k;
  return 'other';
}
const kindOf = (ev) => (ev.type && ev.type !== 'other' ? ev.type : kindOfTitle(ev.title));

// الكلمات المميزة للحدث (اسم المادة مثلًا) بعد شيل كلمات النوع والحشو والأرقام
function sigTokens(title) {
  const all = new Set(Object.values(KIND_WORDS).flat());
  return toks(title).filter((t) => t.length > 1 && !/^\d+$/.test(t) && !all.has(t) && !STOP.has(t));
}
const scriptOf = (tokens) => (tokens.join('').match(/\p{Script=Arabic}/u) ? 'ar' : 'lat');
const overlap = (a, b) => a.some((x) => b.some((y) => x === y || (x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x)))));

const dayKey = (ts) => T.dateKey(T.parts(ts));

function sameDetails(a, b) {
  const aAll = !!(a.all_day ?? a.allDay); const bAll = !!(b.all_day ?? b.allDay);
  const aStart = a.start_ts ?? a.startTs; const bStart = b.start_ts ?? b.startTs;
  if (aAll !== bAll) return false;
  return aAll ? dayKey(aStart) === dayKey(bStart) : Math.abs(aStart - bStart) < 1800;
}

/**
 * هل في حدث شبه ده موجود (في نفس اليوم ونفس النوع)؟
 * لو أسماء المواد واضحة ومختلفة (بنفس الكتابة) يبقى حدثين مختلفين. لو غامضة أو بكتابتين مختلفتين (عربي/إنجليزي) بنعتبره شبه ونسأل.
 */
function findDuplicate({ title, type, startTs }, { excludeId = null } = {}) {
  const kind = type && type !== 'other' ? type : kindOfTitle(title);
  if (kind === 'other') return null;
  const key = dayKey(startTs);
  const candSig = sigTokens(title);
  const rows = db.all("SELECT * FROM calendar_events WHERE status = 'active' AND start_ts >= ? AND start_ts <= ?", startTs - 2 * 86400, startTs + 2 * 86400);
  for (const r of rows) {
    if (r.id === excludeId || dayKey(r.start_ts) !== key || kindOf(r) !== kind) continue;
    const rs = sigTokens(r.title);
    if (candSig.length && rs.length && scriptOf(candSig) === scriptOf(rs) && !overlap(candSig, rs)) continue; // مادتين مختلفتين
    return r;
  }
  return null;
}

// ---------- Google ----------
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
    if (ev.origin === 'external') {
      if (!ev.gcal_id) return { synced: false, reason: 'inactive' };
      await gcal.patchTimes(ev.gcal_id, toGcalShape(ev)); // ميعاد بس، منلمسش باقي حاجة إنت كاتبها
    } else if (ev.gcal_id) await gcal.patch(ev.gcal_id, toGcalShape(ev));
    else db.run('UPDATE calendar_events SET gcal_id = ? WHERE id = ?', await gcal.insert(toGcalShape(ev)), id);
    db.run('UPDATE calendar_events SET sync_error = NULL WHERE id = ?', id);
    return { synced: true };
  } catch (e) {
    db.run('UPDATE calendar_events SET sync_error = ? WHERE id = ?', String(e.message).slice(0, 200), id);
    log.warn(`مزامنة الحدث #${id} فشلت: ${e.message}`);
    return { synced: false, reason: 'error', error: e.message };
  }
}

// قراءة الكالندر الفعلي: أحداثك اليدوية بتتسجل عندي (للمنع من التكرار)، وأي تعديل/حذف إنت عملته في Google بيتتبع
let lastRefresh = 0;
let refreshing = null;
const notes = [];

function refreshFromGcal({ force = false } = {}) {
  if (!gcal.configured()) return Promise.resolve({ ok: false, reason: 'not_configured' });
  if (!force && Date.now() - lastRefresh < 60000) return Promise.resolve({ ok: true, cached: true });
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const now = nowTs();
      const from = now - 86400; const to = now + 90 * 86400;
      const items = (await gcal.listAll(from, to)).map(gcal.parseItem).filter((i) => i.status !== 'cancelled' && !i.recurring && i.startTs);
      const byId = new Map(items.map((i) => [i.gcalId, i]));
      const rows = db.all("SELECT * FROM calendar_events WHERE gcal_id IS NOT NULL AND status = 'active' AND start_ts >= ? AND start_ts <= ?", from, to);
      const known = new Set(db.all('SELECT gcal_id FROM calendar_events WHERE gcal_id IS NOT NULL').map((r) => r.gcal_id));
      let imported = 0; let changed = 0; let removed = 0;

      for (const r of rows) {
        const it = byId.get(r.gcal_id);
        if (!it) { // اتمسح من Google
          db.run('UPDATE calendar_events SET status = ?, updated_ts = ? WHERE id = ?', r.origin === 'bot' ? 'cancelled' : 'removed', now, r.id);
          reminders.removeForEvent(r.id);
          removed++;
          if (r.origin === 'bot') notes.push(`🗑️ الميعاد "${r.title}" اتمسح من الكالندر، فلغيت تذكيراته.`);
          continue;
        }
        const diff = it.title !== r.title || it.startTs !== r.start_ts || it.allDay !== !!r.all_day;
        const mine = r.sync_error || now - r.updated_ts < 90; // لسه بنزامن تعديل مني
        if (diff && !mine) { // إنت عدّلته في Google
          db.run('UPDATE calendar_events SET title = ?, start_ts = ?, end_ts = ?, all_day = ?, gcal_updated = ?, updated_ts = ? WHERE id = ?',
            it.title, it.startTs, it.endTs, it.allDay ? 1 : 0, it.updated, now, r.id);
          if (r.origin === 'bot') reminders.syncForEvent(row(r.id));
          changed++;
          if (r.origin === 'bot') notes.push(`ℹ️ لقيت إنك عدّلت "${r.title}" في الكالندر (${T.describe(it.startTs, now, it.allDay)}). حدّثت تذكيراتي.`);
        } else if (it.updated && it.updated !== r.gcal_updated) db.run('UPDATE calendar_events SET gcal_updated = ? WHERE id = ?', it.updated, r.id);
      }

      for (const it of items) { // أحداث إنت ضفتها بنفسك
        if (known.has(it.gcalId)) continue;
        db.run(
          `INSERT INTO calendar_events (title, start_ts, end_ts, updated_ts, created_ts, type, status, all_day, gcal_id, gcal_updated, origin)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 'external')`,
          it.title.slice(0, 200), it.startTs, it.endTs, now, now, kindOfTitle(it.title), it.allDay ? 1 : 0, it.gcalId, it.updated);
        imported++;
      }
      lastRefresh = Date.now();
      return { ok: true, imported, changed, removed };
    } catch (e) {
      log.warn(`قراءة الكالندر فشلت: ${e.message}`);
      return { ok: false, error: e.message };
    } finally { refreshing = null; }
  })();
  return refreshing;
}
const takeNotes = () => notes.splice(0, notes.length);

// ---------- العمليات ----------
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

// pending -> تنفيذ. asNew: لو الحدث المعلّق كان "تحديث لميعاد موجود"، ده بيضيفه كميعاد جديد منفصل بدل التحديث
async function confirmPending(id, { asNew = false } = {}) {
  const p = row(id);
  if (!p || p.status !== 'pending') return { ok: false, reason: 'not_found' };
  const action = p.pending_action ? JSON.parse(p.pending_action) : { action: 'create' };
  if (asNew && action.alt) {
    db.run("UPDATE calendar_events SET status = 'done' WHERE id = ?", id);
    const r = await create({ ...action.alt, status: 'active' });
    return { ok: true, kind: 'create', id: r.id, after: row(r.id), ...r };
  }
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
// للـ AI: أحداث الجروب + أحداثك اليدوية (عشان يقدر يربط "الامتحان اتأجل" بميعاد إنت كاتبه بنفسك)
const candidatesFor = (groupJid, limit = 20) => db.all(
  "SELECT id, title, type, start_ts, all_day, origin FROM calendar_events WHERE status = 'active' AND (source_group = ? OR origin = 'external') AND start_ts >= ? ORDER BY start_ts LIMIT ?", groupJid, nowTs() - 86400, limit);

// بيعيد مزامنة اللي ما اتزامنش (Google كان واقع أو لسه متظبطش)
async function syncUnsynced(max = 5) {
  if (!gcal.configured()) return 0;
  const rows = db.all("SELECT id FROM calendar_events WHERE status = 'active' AND origin = 'bot' AND gcal_id IS NULL AND start_ts > ? ORDER BY id LIMIT ?", nowTs() - 86400, max);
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

const line = (ev, now = nowTs()) => `${TYPE_AR[ev.type] || 'ميعاد'}: ${ev.title} — ${T.describe(ev.start_ts, now, !!ev.all_day)}${ev.origin === 'external' ? ' 📌' : ''}`;

module.exports = {
  resolveChange, create, update, cancel, confirmPending, rejectPending, listPending, listUpcoming, candidatesFor,
  syncUnsynced, syncToGcal, expirePending, refreshFromGcal, takeNotes, findDuplicate, sameDetails, kindOfTitle, sigTokens,
  row, line, TYPE_AR, TYPES,
};
