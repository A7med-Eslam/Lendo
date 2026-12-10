'use strict';
// الإعدادات العامة. المفاتيح والأرقام بتيجي من .env أو من متغيرات البيئة في الاستضافة.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnvFile();

const digits = (s) => String(s || '').replace(/\D/g, '');
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const env = process.env;

module.exports = {
  ROOT,
  DATA_DIR: path.join(ROOT, 'data'),
  TZ: 'Africa/Cairo',
  prefix: '!',

  botPhone: digits(env.BOT_PHONE),
  ownerNumbers: list(env.OWNER_NUMBER).map(digits).filter(Boolean),
  ownerLids: list(env.OWNER_LIDS), // اختياري، البوت بيتعلمها لوحده

  github: {
    repo: env.GITHUB_REPO || '',
    branch: env.GITHUB_BRANCH || 'main',
    token: env.GITHUB_TOKEN || '',
  },

  // أوامر أقدم من كده (بالثواني) بتتجاهل، عشان رسايل ما بعد الـ restart متتنفذش تاني
  maxCommandAgeSec: 60,

  // حماية حساب البوت: أقصى عدد رسايل في الدقيقة + تأخير عشوائي بينهم (مللي ثانية)
  send: { maxPerMinute: 20, minDelayMs: 900, maxDelayMs: 2200 },
};
