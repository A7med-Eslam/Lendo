'use strict';
// Google Calendar بدون مكتبات: Service Account (JWT) + REST.
// الإعداد: تعمل Service Account، تشارك تقويمك معاه بصلاحية "Make changes to events"، وتحط GOOGLE_CALENDAR_ID (إيميل التقويم).
const fs = require('fs');
const crypto = require('crypto');
const settings = require('../config/settings');
const cfg = require('../config/study');
const log = require('../core/logger');

const SCOPE = 'https://www.googleapis.com/auth/calendar';
const API = 'https://www.googleapis.com/calendar/v3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

let creds; // undefined = لسه ما اتحمّلش، null = مش متظبط
let tokenCache = { value: '', exp: 0 };

function loadCreds() {
  if (creds !== undefined) return creds;
  creds = null;
  try {
    const g = settings.google;
    let raw = '';
    if (g.saJson) raw = g.saJson.trim().startsWith('{') ? g.saJson : Buffer.from(g.saJson, 'base64').toString('utf8');
    else if (fs.existsSync(g.saFile)) raw = fs.readFileSync(g.saFile, 'utf8');
    if (raw) {
      const j = JSON.parse(raw);
      if (j.client_email && j.private_key) creds = { email: j.client_email, key: j.private_key, tokenUri: j.token_uri || 'https://oauth2.googleapis.com/token' };
    }
  } catch (e) { log.error('Google SA: ملف الـ credentials مش سليم', e); }
  return creds;
}

const reset = () => { creds = undefined; tokenCache = { value: '', exp: 0 }; };
const calendarId = () => settings.google.calendarId;
const configured = () => !!(loadCreds() && calendarId());
const serviceEmail = () => loadCreds()?.email || '';

class GcalError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

async function getToken() {
  const c = loadCreds();
  if (!c) throw new GcalError('Google Calendar مش متظبط (GOOGLE_SA_JSON أو data/google-sa.json)');
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.value && tokenCache.exp - 60 > now) return tokenCache.value;
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64u(JSON.stringify({ iss: c.email, scope: SCOPE, aud: c.tokenUri, iat: now, exp: now + 3300 }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claims}`).sign(c.key);
  const res = await fetch(c.tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${head}.${claims}.${b64u(sig)}`,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new GcalError(`فشل تسجيل الدخول لـ Google: ${j.error_description || j.error || res.status}`, res.status);
  tokenCache = { value: j.access_token, exp: now + (j.expires_in || 3600) };
  return tokenCache.value;
}

const hint = (status, msg) => {
  if (status === 404) return 'التقويم مش متشارك مع الـ service account (أو GOOGLE_CALENDAR_ID غلط)';
  if (status === 403) return 'الصلاحية ناقصة: لازم تشارك التقويم مع الـ service account بصلاحية "Make changes to events"';
  return msg;
};

async function api(method, path, body, query) {
  if (!configured()) throw new GcalError('Google Calendar مش متظبط');
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const token = await getToken();
      const qs = query ? `?${new URLSearchParams(query)}` : '';
      const res = await fetch(`${API}/calendars/${encodeURIComponent(calendarId())}${path}${qs}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 204) return {};
      const j = await res.json().catch(() => ({}));
      if (res.ok) return j;
      if (res.status === 401) { tokenCache = { value: '', exp: 0 }; lastErr = new GcalError('401', 401); continue; }
      const msg = j.error?.message || `HTTP ${res.status}`;
      const err = new GcalError(hint(res.status, msg), res.status);
      if (res.status === 429 || res.status >= 500) { lastErr = err; await sleep(attempt * 1200); continue; }
      throw err;
    } catch (e) {
      if (e instanceof GcalError && ![401, 429].includes(e.status) && e.status < 500) throw e;
      lastErr = e;
      await sleep(attempt * 1200);
    }
  }
  throw lastErr;
}

const iso = (ts) => new Date(ts * 1000).toISOString();
const T = require('./timeparse');

// حدث Google -> شكل بسيط
function parseItem(it) {
  const allDay = !!it.start?.date;
  const conv = (o) => {
    if (!o) return null;
    if (o.date) { const [y, m, d] = o.date.split('-').map(Number); return T.toTs(y, m, d, 0, 0); }
    return Math.floor(new Date(o.dateTime).getTime() / 1000);
  };
  const startTs = conv(it.start);
  return {
    gcalId: it.id, title: it.summary || '(بدون عنوان)', startTs, endTs: conv(it.end) || startTs + 3600, allDay,
    updated: it.updated || null, status: it.status, recurring: !!it.recurringEventId, tracked: !!it.extendedProperties?.private?.lendo,
  };
}

function toBody(ev) {
  const body = {
    summary: ev.title,
    description: ev.description || '',
    reminders: { useDefault: false, overrides: cfg.calendar.gcalReminders },
    extendedProperties: { private: { lendo: '1', eventId: String(ev.id ?? '') } },
  };
  if (ev.allDay) {
    // ev.startTs = منتصف الليل بتوقيت القاهرة؛ بنقصّ التاريخ المحلي (ونزود ساعة عشان نبقى جوه اليوم)
    const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: cfg.calendar.timeZone }).format(new Date(t * 1000));
    body.start = { date: day(ev.startTs + 3600) };
    body.end = { date: day(ev.startTs + 3600 + 86400) };
  } else {
    body.start = { dateTime: iso(ev.startTs), timeZone: cfg.calendar.timeZone };
    body.end = { dateTime: iso(ev.endTs || ev.startTs + 3600), timeZone: cfg.calendar.timeZone };
  }
  return body;
}

module.exports = {
  configured, serviceEmail, calendarId, reset, GcalError,
  insert: async (ev) => (await api('POST', '/events', toBody(ev))).id,
  patch: async (gcalId, ev) => api('PATCH', `/events/${encodeURIComponent(gcalId)}`, toBody(ev)),
  remove: async (gcalId) => { try { await api('DELETE', `/events/${encodeURIComponent(gcalId)}`); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } },
  get: (gcalId) => api('GET', `/events/${encodeURIComponent(gcalId)}`),
  list: async (fromTs, toTs) => (await api('GET', '/events', null, { timeMin: iso(fromTs), timeMax: iso(toTs), singleEvents: 'true', orderBy: 'startTime', maxResults: '50' })).items || [],
  // كل الأحداث في الفترة (بيلف على الصفحات، لحد 3 صفحات)
  listAll: async (fromTs, toTs) => {
    const out = []; let pageToken;
    for (let i = 0; i < 3; i++) {
      const q = { timeMin: iso(fromTs), timeMax: iso(toTs), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' };
      if (pageToken) q.pageToken = pageToken;
      const j = await api('GET', '/events', null, q);
      out.push(...(j.items || []));
      pageToken = j.nextPageToken;
      if (!pageToken) break;
    }
    return out;
  },
  // تعديل الميعاد بس (للأحداث اللي إنت عملتها بنفسك: منلمسش عنوانها ولا وصفها ولا تنبيهاتها)
  patchTimes: async (gcalId, ev) => api('PATCH', `/events/${encodeURIComponent(gcalId)}`, (({ start, end }) => ({ start, end }))(toBody(ev))),
  parseItem,
};
