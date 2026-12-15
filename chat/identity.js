'use strict';
// هوية الأعضاء: واتساب بيستخدم أحيانًا LID وأحيانًا الرقم، فبنطابق بالاتنين
const normId = (j) => String(j || '').replace(/:\d+@/, '@');
const numOf = (j) => String(j || '').split('@')[0].split(':')[0];

async function expand(sock, ids) {
  const out = new Set();
  const lm = sock?.signalRepository?.lidMapping;
  for (const raw of (ids || []).filter(Boolean)) {
    const id = normId(raw);
    out.add(id);
    if (!lm) continue;
    try {
      if (id.endsWith('@lid')) {
        const pn = await lm.getPNForLID(id);
        if (pn) out.add(normId(String(pn).includes('@') ? pn : `${pn}@s.whatsapp.net`));
      } else if (id.endsWith('@s.whatsapp.net')) {
        const lid = await lm.getLIDForPN(id);
        if (lid) out.add(normId(String(lid).includes('@') ? lid : `${lid}@lid`));
      }
    } catch { /* مفيش ربط معروف */ }
  }
  return [...out];
}

const intersects = (a, b) => { const s = new Set(a); return (b || []).some((x) => s.has(x)); };
const mentionText = (jid) => `@${numOf(jid)}`;
const keyOf = (ids) => ids.find((i) => i.endsWith('@lid')) || ids[0] || '';

module.exports = { normId, numOf, expand, intersects, mentionText, keyOf };
