'use strict';
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/settings');

const dir = path.join(DATA_DIR, 'logs');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'app.log');
const MAX_BYTES = 1024 * 1024; // 1MB لكل ملف، بنحتفظ بـ 3 ملفات

function rotate() {
  try {
    if (fs.statSync(file).size < MAX_BYTES) return;
    for (let i = 2; i >= 1; i--) {
      const from = i === 1 ? file : `${file}.${i - 1}`;
      if (fs.existsSync(from)) fs.renameSync(from, `${file}.${i}`);
    }
  } catch { /* الملف لسه مش موجود */ }
}

const fmt = (a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a));

function write(level, args) {
  const line = `${new Date().toISOString()} [${level}] ${args.map(fmt).join(' ')}`;
  console.log(line);
  try { rotate(); fs.appendFileSync(file, line + '\n'); } catch { /* مش مشكلة */ }
}

module.exports = {
  info: (...a) => write('INFO', a),
  warn: (...a) => write('WARN', a),
  error: (...a) => write('ERROR', a),
};
