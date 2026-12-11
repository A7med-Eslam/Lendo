'use strict';
// مفاتيح الـ AI الخاصة بجزء المذاكرة فقط (متفصلة تمامًا عن جزء الدردشة)
require('./settings'); // يحمّل .env
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

module.exports = {
  groq: list(process.env.STUDY_GROQ_API_KEYS),
  mistral: list(process.env.STUDY_MISTRAL_API_KEYS),
};
