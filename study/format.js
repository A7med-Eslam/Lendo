'use strict';
// تجهيز الرسايل للـ AI + قايمة الملفات (بتتحسب من قاعدة البيانات مش من الـ AI عشان مفيش تأليف)
const cfg = require('../config/study');
const { TZ } = require('../config/settings');

function time12(ts) {
  const s = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).format(new Date(ts * 1000));
  return s.replace(/\s*AM/i, ' ص').replace(/\s*PM/i, ' م');
}

const parseMeta = (m) => { try { return m ? JSON.parse(m) : {}; } catch { return {}; } };
const clip = (s) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > cfg.maxMessageChars ? `${s.slice(0, cfg.maxMessageChars)}…` : s; };
const who = (r) => `${r.sender_name || 'عضو'}${r.is_admin ? '⭐' : ''}`;

// سطر واحد لكل رسالة. الستيكرز والرسايل الفاضية بتتشال (بتوفر توكنز)
function formatLine(r) {
  const meta = parseMeta(r.media_meta);
  const text = clip(r.text);
  let body;
  switch (r.type) {
    case 'text': body = text; break;
    case 'poll': body = `[استطلاع] ${text}`; break;
    case 'image': body = `[صورة]${text ? ` ${text}` : ''}`; break;
    case 'video': case 'gif': body = `[فيديو]${text ? ` ${text}` : ''}`; break;
    case 'voice': body = `[فويس ${meta.seconds || '?'} ثانية]${r.transcript ? ` "${clip(r.transcript)}"` : ''}`; break;
    case 'audio': body = `[ملف صوتي ${meta.seconds || '?'} ثانية]`; break;
    case 'document': body = `[ملف: ${meta.name || 'بدون اسم'}${meta.pages ? ` - ${meta.pages} صفحة` : ''}]${text ? ` ${text}` : ''}`; break;
    default: return null; // sticker / other
  }
  if (!body || !body.trim()) return null;
  return `[${time12(r.ts)}] ${who(r)}: ${body}${r.edited ? ' (معدّلة)' : ''}`;
}

// الملفات المهمة: كل المستندات، وفويسات/صور الأدمنز أو اللي ليها كابشن
function attachments(rows) {
  const out = [];
  for (const r of rows) {
    const meta = parseMeta(r.media_meta);
    const from = who(r);
    if (r.type === 'document') out.push(`📄 ${meta.name || 'ملف'}${meta.pages ? ` (${meta.pages} ص)` : ''} — ${from}`);
    else if (r.type === 'voice' && (r.is_admin || (meta.seconds || 0) >= 30)) out.push(`🎙️ فويس ${meta.seconds || '?'} ثانية — ${from}`);
    else if (r.type === 'image' && (r.is_admin || clip(r.text))) out.push(`🖼️ صورة${clip(r.text) ? `: ${clip(r.text).slice(0, 60)}` : ''} — ${from}`);
    else if ((r.type === 'video') && (r.is_admin || clip(r.text))) out.push(`🎬 فيديو${clip(r.text) ? `: ${clip(r.text).slice(0, 60)}` : ''} — ${from}`);
  }
  const max = cfg.maxAttachmentsPerGroup;
  if (out.length <= max) return out;
  return [...out.slice(0, max), `… و${out.length - max} ملفات تانية`];
}

module.exports = { formatLine, attachments, time12 };
