'use strict';
const updater = require('../updater');

module.exports = {
  name: 'update',
  aliases: ['تحديث'],
  desc: 'سحب آخر تحديث من GitHub وإعادة التشغيل (force = حتى لو نفس الإصدار)',
  usage: '!update [force]',
  category: 'system',
  ownerOnly: true,
  async run(ctx) {
    await updater.run(ctx, { force: ctx.args[0]?.toLowerCase() === 'force' });
  },
};
