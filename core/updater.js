'use strict';
// التحديث من GitHub: سحب -> فحص syntax -> نسخة احتياطية -> تطبيق -> restart
// الـ supervisor (index.js) بيرجّع النسخة القديمة تلقائيًا لو النسخة الجديدة وقعت أكتر من مرة.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const settings = require('../config/settings');
const state = require('./state');
const log = require('./logger');
const output = require('./output');
const pkg = require('../package.json');

const { ROOT, DATA_DIR } = settings;
const PROTECTED = new Set(['data', 'node_modules', '.git', '.github', '.env']);
const MAX_FILES = 300;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
let running = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const topOf = (rel) => rel.split('/')[0];
const isSafePath = (rel) => rel && !rel.startsWith('/') && !rel.split('/').includes('..') && !rel.includes('\\') && !PROTECTED.has(topOf(rel));

// ---------- ملفات محلية ----------
function listCodeFiles(dir = ROOT, base = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (!base && PROTECTED.has(e.name)) continue;
    if (e.isDirectory()) out.push(...listCodeFiles(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out;
}

function copyFiles(files, fromRoot, toRoot) {
  for (const rel of files) {
    const dst = path.join(toRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(fromRoot, rel), dst);
  }
}

const rmrf = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ } };

function pruneBackups(keep = 2) {
  const dir = path.join(DATA_DIR, 'backups');
  if (!fs.existsSync(dir)) return;
  const items = fs.readdirSync(dir).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const it of items.slice(keep)) rmrf(path.join(dir, it.n));
}

// ---------- GitHub ----------
async function http(url, { token, json = false, scheme = 'Bearer' } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const headers = { 'User-Agent': 'lendo-updater', Accept: json ? 'application/vnd.github+json' : '*/*' };
      if (token) headers.Authorization = `${scheme} ${token}`;
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} (${url.split('?')[0]})`);
      return json ? await res.json() : Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
      await sleep(attempt * 1500);
    } finally { clearTimeout(timer); }
  }
  throw lastErr;
}

async function fetchTree() {
  const { repo, branch, token } = settings.github;
  if (!repo) throw new Error('GITHUB_REPO مش متظبط');
  const j = await http(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { token, json: true });
  if (j.truncated) throw new Error('الريبو كبير زيادة عن المسموح');
  return j.tree.filter((t) => t.type === 'blob');
}

async function fetchFile(rel) {
  const { repo, branch, token } = settings.github;
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  try {
    return await http(`https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/${encoded}`, { token, scheme: 'token' });
  } catch (e) {
    log.warn(`raw فشل لـ ${rel} (${e.message})، بجرب GitHub API`);
    const url = `https://api.github.com/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`;
    const ctrlHeaders = { 'User-Agent': 'lendo-updater', Accept: 'application/vnd.github.raw+json' };
    if (token) ctrlHeaders.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { headers: ctrlHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status} (${rel})`);
    return Buffer.from(await res.arrayBuffer());
  }
}

// ---------- استرجاع ----------
function restore(upd) {
  for (const f of upd.addedFiles || []) rmrf(path.join(ROOT, f));
  const files = listCodeFiles(upd.backupDir, '');
  copyFiles(files, upd.backupDir, ROOT);
}

function npmInstall() {
  const bin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(bin, ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, timeout: 240000, stdio: 'pipe', shell: process.platform === 'win32' });
}

// ---------- الأمر ----------
async function run(ctx, { force = false } = {}) {
  if (running) return ctx.reply('⏳ في تحديث شغال بالفعل، استنى لحد ما يخلص.');
  running = true;
  const tmp = path.join(DATA_DIR, 'update-tmp');
  let upd = null;
  let applied = false;
  const prevUpdate = state.get('update', null); // تحديث سابق ممكن لسه قيد التحقق

  try {
    const cur = pkg.version;
    await ctx.reply(`⏳ جاري سحب آخر تحديث من GitHub (الإصدار الحالي v${cur})...`);

    const tree = (await fetchTree()).filter((t) => isSafePath(t.path));
    if (tree.length > MAX_FILES) throw new Error(`عدد الملفات (${tree.length}) أكبر من المسموح`);
    if (tree.some((t) => t.size > MAX_FILE_BYTES)) throw new Error('في ملف أكبر من 5MB في الريبو');
    const remote = tree.map((t) => t.path);
    for (const req of ['package.json', 'index.js', 'core/main.js']) {
      if (!remote.includes(req)) throw new Error(`الملف ${req} مش موجود في الريبو`);
    }

    const remotePkgBuf = await fetchFile('package.json');
    const remotePkg = JSON.parse(remotePkgBuf.toString('utf8'));
    if (!force && remotePkg.version === cur) {
      return await ctx.reply(`✅ أنت على آخر إصدار (v${cur}).\nلو عدّلت من غير ما تغيّر رقم الإصدار استخدم !update force`);
    }

    // 1) تنزيل في فولدر مؤقت
    rmrf(tmp);
    fs.mkdirSync(tmp, { recursive: true });
    for (const rel of remote) {
      const buf = rel === 'package.json' ? remotePkgBuf : await fetchFile(rel);
      const dst = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, buf);
    }

    // 2) فحص syntax لكل ملفات الـ JS قبل ما نلمس النسخة الشغالة
    for (const rel of remote.filter((r) => r.endsWith('.js'))) {
      try {
        execFileSync(process.execPath, ['--check', path.join(tmp, rel)], { stdio: 'pipe' });
      } catch (e) {
        const msg = String(e.stderr || e.message).split('\n').slice(0, 4).join('\n');
        throw new Error(`خطأ في الكود داخل ${rel}:\n${msg}`);
      }
    }

    // 3) نسخة احتياطية من الكود الحالي
    const localFiles = listCodeFiles();
    const backupDir = path.join(DATA_DIR, 'backups', `${cur}-${Date.now()}`);
    copyFiles(localFiles, ROOT, backupDir);

    const tracked = state.get('trackedFiles', localFiles);
    const depsChanged = JSON.stringify(pkg.dependencies || {}) !== JSON.stringify(remotePkg.dependencies || {});
    upd = {
      from: cur, to: remotePkg.version, status: 'verifying', startedAt: Date.now(), backupDir,
      addedFiles: remote.filter((r) => !localFiles.includes(r)), depsChanged, prevTracked: tracked,
    };

    // 4) تطبيق
    state.set('update', upd); // الأول نسجل، عشان لو حصل قطع نعرف نرجع
    applied = true;
    copyFiles(remote, tmp, ROOT);
    for (const rel of tracked) if (!remote.includes(rel) && isSafePath(rel)) rmrf(path.join(ROOT, rel));

    if (depsChanged) {
      await ctx.reply('📦 المكتبات اتغيرت، جاري تثبيتها...');
      npmInstall();
    }

    state.set('trackedFiles', remote);
    state.set('pendingAnnounce', { from: cur, to: remotePkg.version });
    state.set('lastUpdateAt', Date.now());
    rmrf(tmp);

    await ctx.reply(`✅ تم سحب الكود الجديد (${remote.length} ملفات) وحفظه بنجاح!\n🔄 جاري إعادة تشغيل البوت الآن...`);
    await output.drain();
    await sleep(1500);
    process.exit(42); // الـ supervisor بيشغله تاني فورًا
  } catch (e) {
    log.error('فشل التحديث', e);
    rmrf(tmp);
    if (applied && upd) {
      try { restore(upd); state.set('pendingAnnounce', null); } catch (re) { log.error('فشل الاسترجاع', re); }
    }
    state.set('update', prevUpdate); // منفقدش حماية الرجوع لتحديث سابق لسه قيد التحقق
    await ctx.reply(`❌ فشل التحديث:\n${e.message}\n\nالبوت كمل على النسخة الحالية v${pkg.version}.`).catch(() => {});
  } finally {
    running = false;
  }
}

module.exports = { run, pruneBackups, listCodeFiles };
