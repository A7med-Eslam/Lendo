'use strict';
// حالة البوت الدائمة في data/state.json (كتابة آمنة: ملف مؤقت ثم rename)
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/settings');

fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'state.json');
let data = {};

try {
  data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch (e) {
  if (fs.existsSync(FILE)) {
    try { fs.copyFileSync(FILE, `${FILE}.corrupt-${Date.now()}`); } catch { /* ignore */ }
  }
  data = {};
}

function save() {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

module.exports = {
  get: (key, def) => (data[key] === undefined ? def : data[key]),
  set(key, value) {
    if (value === undefined || value === null) delete data[key];
    else data[key] = value;
    save();
  },
  // يرجّع نسخة محدثة من الـ state من الديسك (السوبرفايزر ممكن يكون عدّل فيه)
  reload() {
    try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* ignore */ }
  },
};
