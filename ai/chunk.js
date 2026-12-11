'use strict';
// تقدير التوكنز (عربي ≈ 2.2 حرف/توكن، تقدير متحفظ) وتقسيم الرسايل لقطع تناسب الحدود
const estimateTokens = (s) => Math.ceil(String(s ?? '').length / 2.2);

function chunkLines(lines, maxTokens) {
  const chunks = [];
  let cur = [];
  let curT = 0;
  const flush = () => { if (cur.length) { chunks.push(cur); cur = []; curT = 0; } };
  for (const raw of lines) {
    let line = String(raw);
    const maxChars = Math.floor(maxTokens * 2.2) - 10;
    while (line.length > maxChars) { // سطر طويل جدًا: نقطعه
      flush();
      chunks.push([line.slice(0, maxChars)]);
      line = line.slice(maxChars);
    }
    const t = estimateTokens(line) + 1;
    if (curT + t > maxTokens) flush();
    cur.push(line);
    curT += t;
  }
  flush();
  return chunks;
}

module.exports = { estimateTokens, chunkLines };
