'use strict';
// التذكيرات: بتتبعت في الخاص في معادها بالظبط، وبتتعوّض بعد أي restart. ومنها تذكيرات تلقائية قبل الامتحانات والكويزات.
const db = require('../core/db');
const log = require('../core/logger');
const output = require('../core/output');
const cfg = require('../config/study');
const T = require('./timeparse');

const nowTs = () => Math.floor(Date.now() / 1000);
let ticking = false;
let lastWarn = 0;

function create({ text, dueTs, kind = 'user', eventId = null }) {
  const r = db.run('INSERT INTO reminders (text, due_ts, created_ts, status, kind, event_id) VALUES (?, ?, ?, ?, ?, ?)',
    text, Math.floor(dueTs), nowTs(), 'pending', kind, eventId);
  return Number(r.lastInsertRowid);
}

const get = (id) => db.get('SELECT * FROM reminders WHERE id = ?', id);
const listPending = (limit = 20) => db.all("SELECT * FROM reminders WHERE status = 'pending' AND kind = 'user' ORDER BY due_ts LIMIT ?", limit);
const listUpcomingAll = (limit = 30) => db.all("SELECT * FROM reminders WHERE status = 'pending' ORDER BY due_ts LIMIT ?", limit);

function cancel(id) {
  const r = get(id);
  if (!r || r.status !== 'pending') return false;
  db.run("UPDATE reminders SET status = 'cancelled' WHERE id = ?", id);
  return true;
}

// تأجيل: لو التذكير لسه مستني بنغيّر معاده، ولو اتبعت بنعمل واحد جديد بنفس النص
function snooze(id, minutes) {
  const r = get(id);
  if (!r || r.kind !== 'user') return null;
  const due = nowTs() + minutes * 60;
  if (r.status === 'pending') { db.run('UPDATE reminders SET due_ts = ? WHERE id = ?', due, id); return { id, dueTs: due, text: r.text }; }
  return { id: create({ text: r.text, dueTs: due }), dueTs: due, text: r.text };
}

function lastSentUser(hours = 12) {
  return db.get("SELECT * FROM reminders WHERE status = 'sent' AND kind = 'user' AND sent_ts >= ? ORDER BY sent_ts DESC LIMIT 1", nowTs() - hours * 3600);
}

function removeForEvent(eventId) {
  db.run("UPDATE reminders SET status = 'cancelled' WHERE event_id = ? AND status = 'pending'", eventId);
}

// تذكيرات واتساب قبل الحدث (بتتعمل من جديد لو الحدث اتعدّل)
function syncForEvent(ev) {
  removeForEvent(ev.id);
  if (ev.status !== 'active') return [];
  const created = [];
  const now = nowTs();
  let dues;
  if (ev.all_day) dues = [ev.start_ts - 4 * 3600, ev.start_ts + 8 * 3600]; // 8م اليوم اللي قبله، و8ص نفس اليوم
  else dues = (cfg.calendar.remindBefore[ev.type] || cfg.calendar.remindBefore.other).map((m) => ev.start_ts - m * 60);
  for (const d of dues) if (d > now + 30) created.push(create({ text: ev.title, dueTs: d, kind: 'event', eventId: ev.id }));
  return created;
}

function compose(r, now) {
  const late = now - r.due_ts;
  const lateTag = late > 300 ? ` _(اتأخر ${Math.round(late / 60)} دقيقة)_` : '';
  if (r.kind === 'event') {
    const ev = db.get('SELECT * FROM calendar_events WHERE id = ?', r.event_id);
    if (!ev || ev.status !== 'active') return null; // الحدث اتلغى
    return `⏰ *تذكير بميعاد*${lateTag}\n${r.text}\n🕒 ${T.describe(ev.start_ts, now, !!ev.all_day)}${ev.all_day ? '' : ` (${T.relativeAr(ev.start_ts - now)})`}`;
  }
  return `⏰ *تذكير*${lateTag}\n${r.text}`;
}

async function tick(now = nowTs()) {
  if (ticking) return 0;
  ticking = true;
  let sent = 0;
  try {
    const due = db.all("SELECT * FROM reminders WHERE status = 'pending' AND due_ts <= ? ORDER BY due_ts LIMIT 20", now);
    for (const r of due) {
      const text = compose(r, now);
      if (text === null) { db.run("UPDATE reminders SET status = 'cancelled' WHERE id = ?", r.id); continue; }
      try {
        if (!(await output.toOwner(text))) throw new Error('مفيش أونر متحدد');
        db.run("UPDATE reminders SET status = 'sent', sent_ts = ? WHERE id = ?", now, r.id);
        sent++;
      } catch (e) {
        if (Date.now() - lastWarn > 600000) { lastWarn = Date.now(); log.warn(`تعذر إرسال تذكير (هيتعاد): ${e.message}`); }
        break; // نفس السبب هيتكرر لباقي التذكيرات، نعيد في الدورة الجاية
      }
    }
  } catch (e) { log.error('reminders.tick', e); } finally { ticking = false; }
  return sent;
}

function start() {
  setInterval(() => tick().catch((e) => log.error('reminders', e)), 15000).unref();
  log.info('التذكيرات شغالة');
}

module.exports = { create, get, listPending, listUpcomingAll, cancel, snooze, lastSentUser, removeForEvent, syncForEvent, tick, start, compose };
