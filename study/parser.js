'use strict';
// تحليل رسالة واتساب إلى سجل بسيط: النوع، النص، وبيانات الميديا (من غير تحميل أي ملف)
const EDIT = 14; // ProtocolMessage.Type.MESSAGE_EDIT
const REVOKE = 0; // ProtocolMessage.Type.REVOKE

function unwrap(m) {
  for (let i = 0; i < 5 && m; i++) {
    const next = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message
      || m.documentWithCaptionMessage?.message;
    if (!next) break;
    m = next;
  }
  return m;
}

const num = (v) => { const n = Number(v?.toString?.() ?? v); return Number.isFinite(n) ? n : null; };
const clean = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '')));

function parseContent(m) {
  if (!m) return null;
  if (m.conversation) return { type: 'text', text: m.conversation, ci: null };
  if (m.extendedTextMessage) return { type: 'text', text: m.extendedTextMessage.text || '', ci: m.extendedTextMessage.contextInfo };
  if (m.imageMessage) {
    const x = m.imageMessage;
    return { type: 'image', text: x.caption || '', ci: x.contextInfo, meta: clean({ mime: x.mimetype, size: num(x.fileLength), w: x.width, h: x.height }) };
  }
  if (m.videoMessage) {
    const x = m.videoMessage;
    return { type: x.gifPlayback ? 'gif' : 'video', text: x.caption || '', ci: x.contextInfo, meta: clean({ mime: x.mimetype, seconds: x.seconds, size: num(x.fileLength) }) };
  }
  if (m.audioMessage) {
    const x = m.audioMessage;
    return { type: x.ptt ? 'voice' : 'audio', text: '', ci: x.contextInfo, meta: clean({ mime: x.mimetype, seconds: x.seconds, size: num(x.fileLength) }) };
  }
  if (m.documentMessage) {
    const x = m.documentMessage;
    return { type: 'document', text: x.caption || '', ci: x.contextInfo, meta: clean({ name: x.fileName, mime: x.mimetype, pages: x.pageCount, size: num(x.fileLength) }) };
  }
  if (m.stickerMessage) return { type: 'sticker', text: '', ci: m.stickerMessage.contextInfo };
  const poll = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3 || m.pollCreationMessageV4 || m.pollCreationMessageV5 || m.pollCreationMessageV6;
  if (poll) return { type: 'poll', text: [poll.name, ...(poll.options || []).map((o) => `- ${o.optionName}`)].join('\n'), ci: poll.contextInfo };
  if (m.locationMessage || m.liveLocationMessage || m.contactMessage || m.contactsArrayMessage) return { type: 'other', text: '', ci: null };
  return null;
}

// يرجّع: {kind:'message',...} | {kind:'edit',targetId,text} | {kind:'revoke',targetId} | null (نتجاهله)
function parse(message) {
  const m = unwrap(message);
  if (!m) return null;

  const pm = m.protocolMessage;
  if (pm) {
    const t = pm.type;
    if (t === EDIT || t === 'MESSAGE_EDIT') {
      const inner = parseContent(unwrap(pm.editedMessage));
      if (!inner || !pm.key?.id) return null;
      return { kind: 'edit', targetId: pm.key.id, text: inner.text };
    }
    if ((t === REVOKE || t === 'REVOKE') && pm.key?.id) return { kind: 'revoke', targetId: pm.key.id };
    return null;
  }
  if (m.reactionMessage) return null; // التفاعلات بتيجي من event خاص

  const c = parseContent(m);
  if (!c) return null;
  const ci = c.ci || {};
  return {
    kind: 'message',
    type: c.type,
    text: c.text || '',
    meta: c.meta || null,
    mentioned: ci.mentionedJid?.length || 0,
    mentionedJids: ci.mentionedJid || [],
    nonJidMentions: num(ci.nonJidMentions) || 0,
  };
}

// تقدير: هل الرسالة @all؟ (شكل @all الحقيقي في واتساب بيتأكد من اللوج أول ما يحصل)
function looksLikeAll(p, groupSize) {
  if (/(^|\s)@(all|everyone|الكل)(\s|$|[.,!؟?])/i.test(p.text)) return true;
  if (p.nonJidMentions > 0 && /@/.test(p.text) === false) return true;
  return p.mentioned >= Math.max(5, Math.ceil((groupSize || 0) * 0.8));
}

module.exports = { parse, looksLikeAll };
