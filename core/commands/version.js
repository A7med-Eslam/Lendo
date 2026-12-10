'use strict';
const pkg = require('../../package.json');
const changelog = require('../changelog');

module.exports = {
  name: 'version',
  aliases: ['اصدار', 'إصدار', 'v'],
  desc: 'رقم الإصدار الحالي وأبرز ما فيه',
  usage: '!version',
  category: 'system',
  ownerOnly: true,
  async run(ctx) {
    const e = changelog.entry(pkg.version);
    const lines = [`🏷️ *ليندو v${pkg.version}*`];
    if (e?.changes?.length) lines.push('', ...e.changes.map((c) => `• ${c}`));
    await ctx.reply(lines.join('\n'));
  },
};
