'use strict';
const state = require('../../core/state');
const gcal = require('../gcal');

const say = (ctx, text) => ctx.reply(text, ctx.isGroup && ctx.jid !== state.get('logGroup') ? 'owner' : 'here');

module.exports = {
  name: 'gcal',
  desc: 'حالة ربط Google Calendar، و!gcal test بيجرّب إضافة وحذف ميعاد تجريبي',
  usage: '!gcal [test]',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    if (!gcal.configured()) {
      return say(ctx, [
        '⚪ *Google Calendar مش متظبط*',
        `• ملف الـ service account: ${gcal.serviceEmail() ? '✅' : '❌ (GOOGLE_SA_JSON أو data/google-sa.json)'}`,
        `• GOOGLE_CALENDAR_ID: ${gcal.calendarId() ? '✅' : '❌ (إيميل التقويم)'}`,
        'الخطوات في README (قسم Google Calendar).',
      ].join('\n'));
    }
    if ((ctx.args[0] || '').toLowerCase() !== 'test') {
      return say(ctx, `🟢 *Google Calendar متظبط*\n• الـ service account: ${gcal.serviceEmail()}\n• التقويم: ${gcal.calendarId()}\nللتجربة: !gcal test`);
    }
    const steps = [];
    let id;
    const start = Math.floor(Date.now() / 1000) + 3600;
    try {
      id = await gcal.insert({ id: 'test', title: '🧪 تجربة ليندو (هتتمسح)', startTs: start, endTs: start + 900, description: 'حدث تجريبي من ليندو' });
      steps.push('✅ إضافة ميعاد تجريبي');
      await gcal.get(id); steps.push('✅ قراءته');
      await gcal.remove(id); steps.push('✅ حذفه');
      steps.push('', 'كل حاجة شغالة. الكالندر جاهز.');
    } catch (e) {
      steps.push(`❌ ${e.message}`);
      if (id) { try { await gcal.remove(id); } catch { /* ignore */ } }
    }
    return say(ctx, ['🧪 *اختبار Google Calendar*', ...steps].join('\n'));
  },
};
