'use strict';
const state = require('../state');
const announcer = require('../announcer');

module.exports = {
  name: 'setlog',
  desc: 'اكتبه جوه جروب Testing لتعيينه كجروب اللوج (ردود الأوامر وتقارير التحديث)',
  usage: '!setlog',
  category: 'system',
  ownerOnly: true,
  groupOnly: true,
  reply: 'here',
  async run(ctx) {
    state.set('logGroup', ctx.jid);
    await ctx.reply('✅ تم تعيين الجروب ده كجروب اللوج. من دلوقتي ردود الأوامر وتقارير التحديث هتتبعت هنا.');
    await announcer.announce(); // لو في ملخص تحديث مأجّل يتبعت دلوقتي
  },
};
