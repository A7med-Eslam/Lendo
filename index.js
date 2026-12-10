'use strict';
// الـ Supervisor: بيشغّل البوت ويعيد تشغيله لو وقع، ويرجّع النسخة القديمة لو تحديث جديد وقع 3 مرات ورا بعض.
// ملاحظة: الملف ده عمدًا صغير ومستقل (مفيهوش اعتماد على باقي الكود).
process.env.TZ = process.env.TZ || 'Africa/Cairo';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const STATE = path.join(DATA, 'state.json');
const MAIN = path.join(ROOT, 'core', 'main.js');
const RESTART_CODE = 42; // طلب إعادة تشغيل متعمد (بعد التحديث)

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } };
function writeState(s) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(`${STATE}.tmp`, JSON.stringify(s, null, 2));
  fs.renameSync(`${STATE}.tmp`, STATE);
}
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name); const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

function rollback(upd) {
  try {
    if (!upd.backupDir || !fs.existsSync(upd.backupDir)) throw new Error('النسخة الاحتياطية مش موجودة');
    for (const f of upd.addedFiles || []) fs.rmSync(path.join(ROOT, f), { force: true });
    copyDir(upd.backupDir, ROOT);
    const st = readState();
    st.update = null;
    st.pendingAnnounce = null;
    if (upd.prevTracked) st.trackedFiles = upd.prevTracked;
    st.lastRollback = { failedVersion: upd.to, restoredVersion: upd.from, reason: 'crash-loop', ts: Date.now(), announced: false };
    writeState(st);
    if (upd.depsChanged) {
      try {
        execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', timeout: 240000, shell: process.platform === 'win32' });
      } catch (e) { console.error('npm install بعد الرجوع فشل:', e.message); }
    }
    console.error(`↩️ تم الرجوع من v${upd.to} إلى v${upd.from}`);
    return true;
  } catch (e) {
    console.error('فشل الرجوع للنسخة القديمة:', e.message);
    const st = readState();
    if (st.update) { st.update.status = 'rollback_failed'; writeState(st); }
    return false;
  }
}

let child = null;
let stopping = false;
let crashes = [];
let delay = 2000;

function start() {
  const startedAt = Date.now();
  child = spawn(process.execPath, [MAIN], { stdio: 'inherit', cwd: ROOT, env: process.env });
  child.on('exit', (code, signal) => {
    child = null;
    if (stopping) process.exit(0);
    if (code === RESTART_CODE) { delay = 2000; return setTimeout(start, 500); }

    const now = Date.now();
    if (now - startedAt > 120000) { crashes = []; delay = 2000; } // اشتغل فترة كويسة قبل ما يقع
    crashes.push(now);
    crashes = crashes.filter((t) => now - t < 5 * 60000);
    console.error(`⚠️ البوت وقع (code=${code} signal=${signal || '-'}) - مرة ${crashes.length}`);

    const upd = readState().update;
    if (upd && upd.status === 'verifying' && crashes.length >= 3) {
      if (rollback(upd)) { crashes = []; delay = 2000; return setTimeout(start, 500); }
    }
    delay = Math.min(30000, delay * 2);
    setTimeout(start, delay);
  });
}

function stop() {
  stopping = true;
  if (child) child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 8000).unref();
  if (!child) process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

start();
