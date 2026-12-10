'use strict';
// تحميل الأوامر تلقائيًا من core/commands (وكمان study/commands و chat/commands لما نضيفهم)
const fs = require('fs');
const path = require('path');
const { ROOT } = require('../config/settings');
const log = require('./logger');

const byName = new Map();
const all = [];

function load() {
  const dirs = [path.join(__dirname, 'commands'), path.join(ROOT, 'study', 'commands'), path.join(ROOT, 'chat', 'commands')];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      try {
        const cmd = require(path.join(dir, f));
        if (!cmd.name || typeof cmd.run !== 'function') throw new Error('الأمر لازم يكون له name و run');
        all.push(cmd);
        for (const n of [cmd.name, ...(cmd.aliases || [])]) byName.set(n.toLowerCase(), cmd);
      } catch (e) { log.error(`فشل تحميل الأمر ${f}`, e); }
    }
  }
  log.info(`تم تحميل ${all.length} أمر`);
}

module.exports = { load, find: (n) => byName.get(String(n).toLowerCase()), all: () => all };
