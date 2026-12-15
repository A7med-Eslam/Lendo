'use strict';
// بصمة المحتوى (للحظر بـ !ban): نص، رابط، أو ميديا (SHA256 بتاع الملف نفسه، من غير تحميل)
const crypto = require('crypto');
const { normName } = require('../study/groups');

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const hex = (b) => (b ? Buffer.from(b).toString('hex') : null);
const normText = (s) => normName(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

function unwrap(m) {
  for (let i = 0; i < 5 && m; i++) {
    const next = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message;
    if (!next) break;
    m = next;
  }
  return m;
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'،]+/giu;
function normUrl(u) {
  try {
    let s = u.replace(/[)\].,!?؟،]+$/u, '');
    if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
    const x = new URL(s);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|igshid|gclid|si$|ref$)/i.test(k)) x.searchParams.delete(k);
    const q = x.searchParams.toString();
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch { return null; }
}

/**
 * يحلل رسالة واتساب (محتوى الرسالة نفسه) ويرجّع:
 * { type, tags:Set, text, fps:[{kind,hash,preview}], primary:[...] }
 */
function analyze(message) {
  const m = unwrap(message);
  const out = { type: 'other', tags: new Set(), text: '', fps: [], primary: [] };
  if (!m) return out;
  let media = null; let text = '';

  if (m.conversation) { out.type = 'text'; text = m.conversation; }
  else if (m.extendedTextMessage) { out.type = 'text'; text = m.extendedTextMessage.text || ''; }
  else if (m.stickerMessage) { out.type = 'sticker'; media = { kind: 'sticker', x: m.stickerMessage }; }
  else if (m.imageMessage) { out.type = 'image'; text = m.imageMessage.caption || ''; media = { kind: 'image', x: m.imageMessage }; }
  else if (m.videoMessage) { const gif = !!m.videoMessage.gifPlayback; out.type = gif ? 'gif' : 'video'; text = m.videoMessage.caption || ''; media = { kind: out.type, x: m.videoMessage }; }
  else if (m.audioMessage) { out.type = m.audioMessage.ptt ? 'voice' : 'audio'; media = { kind: out.type, x: m.audioMessage }; out.tags.add('voice'); }
  else if (m.documentMessage) { out.type = 'document'; text = m.documentMessage.caption || ''; media = { kind: 'document', x: m.documentMessage }; }
  else if (m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3) { out.type = 'poll'; const p = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3; text = p.name || ''; }

  out.text = text;
  out.tags.add(out.type);
  if (out.type === 'text' && text.trim()) out.tags.add('text');

  if (media) {
    const h = hex(media.x.fileSha256);
    if (h) out.fps.push({ kind: media.kind, hash: `${media.kind}:${h}`, preview: `[${media.kind}]${text ? ` ${text.slice(0, 30)}` : ''}` });
  }
  const mediaCount = out.fps.length;

  const urls = [...new Set((text.match(URL_RE) || []).map(normUrl).filter(Boolean))];
  if (urls.length) out.tags.add('link');
  for (const u of urls) out.fps.push({ kind: 'link', hash: `link:${sha1(u)}`, preview: u.slice(0, 60) });
  const urlCount = urls.length;

  const nt = normText(text);
  if (nt.length >= 2) out.fps.push({ kind: 'text', hash: `text:${sha1(nt)}`, preview: text.trim().replace(/\s+/g, ' ').slice(0, 40) });

  // اللي بيتحظر بـ !ban: الميديا لو فيه، وإلا الروابط، وإلا النص
  out.primary = mediaCount ? out.fps.slice(0, mediaCount) : urlCount ? out.fps.slice(0, urlCount) : out.fps.filter((f) => f.kind === 'text');
  return out;
}

module.exports = { analyze, unwrap, normText, normUrl };
