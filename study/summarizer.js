'use strict';
// التلخيص: بيجمع الرسايل اللي لسه متلخصتش، يلخّص كل جروب لوحده (map-reduce لو كبير)، يبعت الملخص في الخاص،
// وبعد ما الإرسال ينجح بس بيعلّم الرسايل إنها اتلخصت (فمفيش رسالة بتضيع لو حصل فشل أو restart).
const db = require('../core/db');
const log = require('../core/logger');
const output = require('../core/output');
const ai = require('../ai');
const { chunkLines, estimateTokens } = require('../ai/chunk');
const cfg = require('../config/study');
const P = require('./prompts');
const { formatLine, attachments, time12 } = require('./format');
const voice = require('./voice');

const MAX_MSG = 3500;
let running = false;

const llm = async (messages, maxTokens, effort) => (await ai.study.chat({ task: 'summary', messages, maxTokens, effort })).text;

async function summarizeGroup(name, lines) {
  const chunks = chunkLines(lines, cfg.chunkTokens);
  if (chunks.length === 1) return llm(P.finalMessages(name, chunks[0]), cfg.finalMaxTokens, 'medium');

  let notes = [];
  for (let i = 0; i < chunks.length; i++) notes.push(await llm(P.mapMessages(name, chunks[i], i + 1, chunks.length), cfg.mapMaxTokens, 'low'));
  notes = notes.filter((n) => !/^\s*لا شيء/.test(n));
  if (!notes.length) return 'مفيش جديد مهم.';

  // لو النقاط نفسها كتير: ندمجها على مراحل لحد ما تدخل في طلب واحد
  for (let guard = 0; guard < 4 && notes.length > 1 && estimateTokens(notes.join('\n---\n')) > cfg.chunkTokens; guard++) {
    const groups = chunkLines(notes, cfg.chunkTokens);
    if (groups.length === notes.length) break;
    const merged = [];
    for (const g of groups) merged.push(g.length === 1 ? g[0] : await llm(P.mergeMessages(name, g), cfg.mapMaxTokens, 'low'));
    notes = merged;
  }
  return llm(P.reduceMessages(name, notes), cfg.finalMaxTokens, 'medium');
}

// نقسم الرسايل الطويلة على أكتر من رسالة واتساب
function pack(parts) {
  const out = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const part of parts.filter(Boolean)) {
    if (part.length > MAX_MSG) {
      push();
      let buf = '';
      for (const line of part.split('\n')) {
        if (buf.length + line.length + 1 > MAX_MSG) { out.push(buf.trim()); buf = ''; }
        buf += `${line}\n`;
      }
      cur = buf;
      continue;
    }
    if (cur.length + part.length + 2 > MAX_MSG) push();
    cur += `${cur ? '\n\n' : ''}${part}`;
  }
  push();
  return out;
}

function headerFor({ kind, label, late, count, groups }) {
  const stats = `${groups} جروب • ${count} رسالة`;
  if (kind === 'manual') return `📚 *ملخص فوري* — ${stats}\n_الرسايل دي هتتلخص تاني في الملخص المجدول._`;
  if (kind === 'count') return `📚 *ملخص (وصلت ${count} رسالة)* — ${stats}`;
  if (kind === 'retry') return `📚 *ملخص${label ? ` ${label}` : ''} (اتأخر)* — ${stats}`;
  return `📚 *ملخص ${label}*${late ? ` _(اتأخر لحد ${time12(Math.floor(Date.now() / 1000))})_` : ''} — ${stats}`;
}

async function run({ kind = 'scheduled', mark = true, label = '', late = false } = {}) {
  if (running) return { status: 'busy' };
  running = true;
  try {
    await voice.waitIdle(); // الفويسات اللي لسه بتتفرّغ نصها يدخل الملخص
    const snap = Number(db.get('SELECT COALESCE(MAX(id), 0) AS m FROM messages').m);
    const rows = db.all(
      `SELECT m.*, w.name AS group_name FROM messages m JOIN watched_groups w ON w.jid = m.group_jid
       WHERE m.summarized = 0 AND m.deleted = 0 AND m.id <= ? ORDER BY m.group_jid, m.ts, m.id`, snap);
    if (!rows.length) return { status: 'empty' };

    const byGroup = new Map();
    for (const r of rows) {
      if (!byGroup.has(r.group_jid)) byGroup.set(r.group_jid, { name: r.group_name, rows: [] });
      byGroup.get(r.group_jid).rows.push(r);
    }

    const sections = []; const done = []; const failed = []; let lastError = '';
    for (const [jid, g] of byGroup) {
      const lines = g.rows.map(formatLine).filter(Boolean);
      let text;
      try {
        text = lines.length ? await summarizeGroup(g.name, lines) : 'مفيش جديد مهم (ستيكرز أو تفاعلات بس).';
      } catch (e) {
        lastError = e.attempts ? e.attempts.map((a) => `${a.provider}: ${a.failed || a.skipped}`).join(' | ') : e.message;
        log.error(`فشل تلخيص "${g.name}": ${lastError}`);
        failed.push(g.name);
        continue;
      }
      const att = attachments(g.rows);
      sections.push([`📌 *${g.name}* (${g.rows.length} رسالة)`, text.trim(), att.length ? `📎 *ملفات ومرفقات:*\n${att.join('\n')}` : ''].filter(Boolean).join('\n'));
      done.push(jid);
    }
    if (!sections.length) return { status: 'failed', failed, error: lastError };

    const count = done.reduce((a, j) => a + byGroup.get(j).rows.length, 0);
    const parts = pack([
      headerFor({ kind, label, late, count, groups: done.length }),
      ...sections,
      failed.length ? `⚠️ مقدرتش ألخص: ${failed.join('، ')} — هتتلخص في الملخص الجاي.` : '',
    ]);
    for (const part of parts) {
      if (!(await output.toOwner(part))) throw new Error('مفيش رقم أونر لإرسال الملخص (OWNER_NUMBER/OWNER_LIDS)');
    }

    // الإرسال نجح => نعلّم الرسايل (بس اللي اتلخصت فعلًا وقبل لحظة البداية)
    if (mark) {
      db.tx(() => { for (const jid of done) db.run('UPDATE messages SET summarized = 1 WHERE group_jid = ? AND summarized = 0 AND id <= ?', jid, snap); });
    }
    db.run('INSERT INTO summaries (kind, ts, from_ts, to_ts, msg_count, text) VALUES (?, ?, ?, ?, ?, ?)',
      kind, Math.floor(Date.now() / 1000), Math.min(...rows.map((r) => r.ts)), Math.max(...rows.map((r) => r.ts)), count, parts.join('\n\n'));
    return { status: 'ok', count, groups: done.length, failed };
  } catch (e) {
    log.error('فشل الملخص', e);
    return { status: 'failed', failed: [], error: e.message };
  } finally {
    running = false;
  }
}

module.exports = { run, pack, isRunning: () => running };
