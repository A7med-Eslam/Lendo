'use strict';
const ai = require('../../ai');

const REASONS = {
  no_key: 'مفيش مفتاح', cooldown: 'في كولداون', too_big: 'الطلب أكبر من حد الدقيقة',
  daily_requests: 'خلص حد الطلبات اليومي', daily_tokens: 'خلص حد التوكنز اليومي', bad_keys: 'المفاتيح مرفوضة',
};
const DEFAULT_PROMPT = 'لخّص في جملة واحدة: الدكتور قال إن الكويز اتأجل لبكرة الساعة 4 العصر بدل النهاردة، ولازم نراجع الـ chapter 3 و 4.';

function describe(a) {
  const name = `${a.provider}/${a.model.split('/').pop()}`;
  if (a.ok) return `✅ ${name}`;
  if (a.skipped) return `⏭️ ${name}: ${REASONS[a.skipped] || a.skipped}${a.secs ? ` (${a.secs}ث)` : ''}`;
  return `❌ ${name}: ${a.failed}`;
}

module.exports = {
  name: 'ai',
  desc: 'حالة مزودي الـ AI (للمذاكرة) أو اختبارهم: !ai test [نص]',
  usage: '!ai [test <نص>]',
  category: 'system',
  ownerOnly: true,
  async run(ctx) {
    if (ctx.args[0]?.toLowerCase() === 'test') {
      const prompt = ctx.args.slice(1).join(' ') || DEFAULT_PROMPT;
      try {
        const r = await ai.study.chat({
          task: 'test', maxTokens: 400,
          messages: [
            { role: 'system', content: 'أنت مساعد دقيق. رد بالعربي المصري باختصار شديد.' },
            { role: 'user', content: prompt },
          ],
        });
        return await ctx.reply([
          `✅ *رد من ${r.provider}* (${r.model})`,
          `⏱️ ${(r.ms / 1000).toFixed(1)} ثانية | 🔢 ${r.tokens} توكن${r.redactions ? ` | 🔒 اتخفى ${r.redactions}` : ''}`,
          '', r.text,
          ...(r.attempts.length > 1 ? ['', '*المحاولات:*', ...r.attempts.map(describe)] : []),
        ].join('\n'));
      } catch (e) {
        return await ctx.reply(['❌ *فشل الاختبار*', e.message, '', ...(e.attempts || []).map(describe)].join('\n'));
      }
    }

    const rows = ai.study.status();
    const lines = ['🤖 *مزودو الـ AI (المذاكرة)*', ''];
    for (const r of rows) {
      const lim = r.limits;
      const name = `${r.provider}/${r.model.split('/').pop()}`;
      if (!r.keys) { lines.push(`• ${name}: ⚪ مفيش مفتاح`); continue; }
      const day = lim.tpd ? `${r.used.tokens}/${lim.tpd} توكن` : `${r.used.tokens} توكن`;
      const reqs = lim.rpd ? `${r.used.requests}/${lim.rpd} طلب` : `${r.used.requests} طلب`;
      lines.push(`• ${name}: ${r.cooldownSecs ? `⏸️ كولداون ${r.cooldownSecs}ث` : '🟢'} | ${reqs} | ${day}${r.used.errors ? ` | أخطاء ${r.used.errors}` : ''}`);
    }
    lines.push('', 'للاختبار: !ai test');
    await ctx.reply(lines.join('\n'));
  },
};
