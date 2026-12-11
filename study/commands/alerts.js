'use strict';
const output = require('../../core/output');
const cfg = require('../../config/study');
const alerts = require('../alerts');

module.exports = {
  name: 'alerts',
  aliases: ['تنبيهات'],
  desc: 'حالة التنبيهات الفورية، و!alerts test بيبعتلك تنبيه تجريبي في الخاص',
  usage: '!alerts [test]',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    if (ctx.args[0]?.toLowerCase() === 'test') {
      const ok = await output.toOwner('🔔 *تنبيه تجريبي: @all من أدمن*\n📌 جروب تجريبي\n👤 د. أحمد ⭐ • 2:30 م\n\nلو وصلتك الرسالة دي في الخاص يبقى التنبيهات هتوصلك كده.');
      return ctx.reply(ok ? '✅ بعتلك تنبيه تجريبي في الخاص.' : '⚠️ مقدرتش أبعت: OWNER_NUMBER أو OWNER_LIDS مش متحدد.', ctx.isGroup ? 'owner' : 'here');
    }
    const c = alerts.recentCounts();
    const a = cfg.alerts;
    const lines = [
      '🔔 *التنبيهات الفورية*',
      `• @all من أدمن: ${c.all || 0}`,
      `• اسمك اتذكر: ${c.name || 0}`,
      `• تفاعلات (أكتر من ${a.reactionThreshold}): ${c.reactions || 0}`,
      `• ملف/فويس مهم من أدمن: ${c.media || 0}`,
      '(آخر 24 ساعة)',
      '',
      `الأسماء اللي بتتراقب: ${a.nameAliases.join('، ')}`,
      'بتتبعت في أي وقت (حتى 12ص–8ص) وبتفضل في الملخص الجاي.',
    ];
    await ctx.reply(lines.join('\n'), ctx.isGroup ? 'owner' : 'here');
  },
};
