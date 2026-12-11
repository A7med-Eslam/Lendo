'use strict';
// عدّاد الاستهلاك اليومي لكل مزود (بتوقيت القاهرة)
const db = require('../core/db');
const { TZ } = require('../config/settings');

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

function add(scope, provider, model, { requests = 1, tokens = 0, errors = 0 } = {}) {
  db.run(
    `INSERT INTO api_usage (day, scope, provider, model, requests, tokens, errors) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (day, scope, provider, model) DO UPDATE SET
       requests = requests + excluded.requests, tokens = tokens + excluded.tokens, errors = errors + excluded.errors`,
    today(), scope, provider, model, requests, tokens, errors,
  );
}

// الحد اليومي بيتحسب على الحساب كله (مش لكل scope)، لأن Groq بيحسبه على المنظمة
function usedToday(provider, model) {
  const r = db.get(
    'SELECT COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(tokens),0) AS tokens, COALESCE(SUM(errors),0) AS errors FROM api_usage WHERE day = ? AND provider = ? AND model = ?',
    today(), provider, model,
  );
  return { requests: Number(r.requests), tokens: Number(r.tokens), errors: Number(r.errors) };
}

module.exports = { add, usedToday, today };
