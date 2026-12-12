'use strict';
const state = require('../../core/state');
const reminders = require('../reminders');
const T = require('../timeparse');

const say = (ctx, text) => ctx.reply(text, ctx.isGroup && ctx.jid !== state.get('logGroup') ? 'owner' : 'here');

module.exports = {
  name: 'remind',
  aliases: ['تذكيرات'],
  desc: 'تذكيراتك المستنية، أو !remind cancel <رقم>. (للإضافة اكتبلي بالكلام: "فكرني ...")',
  usage: '!remind [cancel <رقم>]',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    if (['cancel', 'الغاء', 'إلغاء', 'شيل'].includes((ctx.args[0] || '').toLowerCase())) {
      const id = Number(ctx.args[1]);
      if (!Number.isInteger(id)) return say(ctx, 'اكتب رقم التذكير: !remind cancel 5');
      return say(ctx, reminders.cancel(id) ? `🗑️ اتلغى التذكير #${id}` : `⚠️ مفيش تذكير مستني برقم ${id}`);
    }
    const rs = reminders.listPending(20);
    if (!rs.length) return say(ctx, 'مفيش تذكيرات مستنية. قولي "فكرني ..." وهضيفه.');
    const now = Math.floor(Date.now() / 1000);
    return say(ctx, ['⏰ *تذكيراتك*', ...rs.map((r) => `#${r.id} ${r.text} — ${T.describe(r.due_ts, now)}`)].join('\n'));
  },
};
