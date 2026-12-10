'use strict';
const registry = require('../registry');
const pkg = require('../../package.json');

const CATS = { system: '🔧 النظام', study: '📚 المذاكرة', chat: '💬 الدردشة والإدارة' };

module.exports = {
  name: 'help',
  aliases: ['اوامر', 'أوامر', 'commands', '?'],
  desc: 'عرض كل أوامر البوت (أو ابعت ! لوحدها)',
  usage: '!',
  category: 'system',
  async run(ctx) {
    const lines = [`📋 *أوامر ليندو* (v${pkg.version})`, ''];
    for (const [key, label] of Object.entries(CATS)) {
      const cmds = registry.all().filter((c) => (c.category || 'system') === key && (ctx.isOwner || !c.ownerOnly));
      if (!cmds.length) continue;
      lines.push(`*${label}*`);
      for (const c of cmds) lines.push(`• ${c.usage || '!' + c.name} — ${c.desc}${c.ownerOnly ? ' 🔒' : ''}`);
      lines.push('');
    }
    lines.push('🔒 = للأونر فقط');
    await ctx.reply(lines.join('\n'));
  },
};
