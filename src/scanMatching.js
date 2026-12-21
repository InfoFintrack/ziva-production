// Pure helpers for the job-card scan (no network calls) — kept separate so they can be tested.

export const digits = v => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');

const GARMENT_OP = { shirt: 'Shirt', trouser: 'Trouser', dupatta: 'Dupatta' };
export const garmentToOperation = g => GARMENT_OP[String(g || '').toLowerCase()] || null;

// "15-12-26" / "15/12/2026" (day-month-year as written on the card) -> "2026-12-15"
export function parseCardDate(text, today = new Date().toISOString().slice(0, 10)) {
  const m = String(text || '').trim().match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2}|\d{4})$/);
  if (!m) return { iso: null, problem: 'Receive date could not be read' };
  const day = Number(m[1]), month = Number(m[2]);
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day)
    return { iso: null, problem: `Receive date "${text}" is not a real date` };
  const iso = d.toISOString().slice(0, 10);
  if (iso > today) return { iso, problem: `Receive date ${text} is in the future — probably a mistake on the card` };
  return { iso, problem: null };
}

const clean = s => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
function lev(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
// 0..1 — how alike two person names are (handles small spelling differences and extra words)
export function nameSimilarity(a, b) {
  const A = clean(a), B = clean(b);
  if (!A.length || !B.length) return 0;
  const one = (x, y) => ((x.length === 1 || y.length === 1) && x[0] === y[0] ? 0.9 : 1 - lev(x, y) / Math.max(x.length, y.length));
  const score = (x, Y) => Math.max(...Y.map(y => one(x, y)));
  const ab = A.reduce((s, x) => s + score(x, B), 0) / A.length;
  const ba = B.reduce((s, y) => s + score(y, A), 0) / B.length;
  return Math.max(ab, ba);
}

// Best stitcher for a card: name and the number in the card code (Z-28 -> 28) both count.
export function matchStitcher(card, stitchers) {
  const codeNum = digits(card?.worker_code);
  let best = null;
  for (const s of stitchers || []) {
    const sim = nameSimilarity(card?.worker_name, s.name);
    const codeHit = !!codeNum && digits(s.stitcher_code) === codeNum;
    const score = sim + (codeHit ? 0.35 : 0);
    if (!best || score > best.score) best = { stitcher: s, sim, codeHit, score };
  }
  if (!best || best.sim < (best.codeHit ? 0.45 : 0.6)) return { stitcher: null, confidence: 'none', note: 'Worker not found in ProdFlow' };
  if (best.sim >= 0.85 || (best.codeHit && best.sim >= 0.7)) return { stitcher: best.stitcher, confidence: 'high', note: null };
  return { stitcher: best.stitcher, confidence: 'check', note: `Closest name is "${best.stitcher.name}" — please confirm` };
}

export const matchPO = (poText, pos) => {
  const n = digits(poText);
  return n ? (pos || []).find(p => digits(p.po_number) === n) || null : null;
};

// Everything that stops a line from being saved. Date problems clear once the date is corrected.
export function lineBlockers(l, today) {
  const b = [...(l.blocking || [])];
  if (!l.date) b.push(l.dateProblem || 'Enter the receive date');
  else if (l.date > today) b.push(l.date === l.origDate && l.dateProblem ? l.dateProblem : 'Receive date is in the future');
  if (!(Number(l.qty) > 0)) b.push('Enter the received quantity');
  return b;
}

// Turn scanned rows into claim lines. Rows with nothing received are listed separately.
export function buildScanLines(card, pos, today) {
  const lines = [], skipped = [];
  (card?.rows || []).forEach((r, i) => {
    const key = `${i}`;
    if (!(Number(r.received_qty) > 0)) { skipped.push({ key, sr: r.sr, po: r.po_number, reason: 'Nothing received on this row yet' }); return; }
    const flags = [], blocking = [];
    const po = matchPO(r.po_number, pos);
    if (!po) blocking.push(`PO ${r.po_number || '?'} not found in ProdFlow`);
    const operation = garmentToOperation(r.garment);
    if (!operation) blocking.push(`Description "${r.description_text || '?'}" is not Shirt, Trouser or Dupatta`);
    const date = parseCardDate(r.recv_date, today);
    (r.ditto || []).forEach(f => flags.push(`${f} copied from the row above (ditto mark)`));
    (r.uncertain || []).forEach(f => flags.push(`Check ${f.replace('_', ' ')} — hard to read`));
    lines.push({
      key, sr: r.sr, scannedPo: r.po_number, po_number: po?.po_number || '', component: (r.garment || '').toLowerCase(),
      operation, qty: String(Math.round(Number(r.received_qty))), date: date.iso || '', origDate: date.iso || '',
      dateProblem: date.problem, flags, blocking, include: !blocking.length && !date.problem,
    });
  });
  return { lines, skipped };
}
