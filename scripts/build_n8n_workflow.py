"""Generate the importable n8n workflow: n8n/weekly_pulse_workflow.json

Usage:
    python3 scripts/build_n8n_workflow.py

Edit settings in the workflow's "Config" node after import (no need to rebuild).
"""
import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "n8n" / "weekly_pulse_workflow.json"

CSV_URL = "https://raw.githubusercontent.com/SakshiTiwari07/WEEKLY-PRODUCT-PULSE/main/data/reviews_n8n.csv"
DOC_ID = "1mrUAs2mJ8AjJq1i5ZiTM3nRJw1c0m2b3zawX-tg5om8"
GEMINI_MODEL = "models/gemini-3.5-flash-lite"

# ---------------------------------------------------------------- Code nodes (JS)

PREPARE_JS = r"""
// Reviews sent by the web app (already filtered by time range / ratings) take priority
const fromApp = $('Run from app (webhook)').isExecuted ? ($('Run from app (webhook)').first().json.body || {}) : {};
if (Array.isArray(fromApp.reviews) && fromApp.reviews.length) {
  const reviews = fromApp.reviews
    .filter(r => r && r.text)
    .map((r, i) => ({ id: String(r.id || `r${i}`).slice(0, 8), rating: Number(r.rating) || null, date: String(r.date || ''), text: String(r.text) }));
  const dates = reviews.map(r => r.date).filter(Boolean).sort();
  return [{ json: { review_count: reviews.length, date_from: dates[0] || '', date_to: dates.at(-1) || '',
    source: fromApp.source_label || 'web app', reviews,
    reviews_block: reviews.map(r => `[${r.id}] (${r.rating ?? '?'}★, ${r.date}) ${r.text}`).join('\n') } }];
}

// Otherwise parse the reviews CSV from GitHub (handles quoted fields with commas / newlines)
const csv = $input.first().json.data;
function parseCSV(text) {
  const rows = []; let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}
const [header, ...data] = parseCSV(csv);
const all = data
  .filter(r => r.length === header.length)
  .map(r => Object.fromEntries(header.map((h, i) => [h, r[i]])));
if (!all.length) throw new Error('No reviews parsed from CSV. Check csv_url in the Config node.');

// Keep the last 12 weeks relative to the newest review
const dateTo = all.map(r => r.date).sort().at(-1);
const cutoff = new Date(new Date(dateTo).getTime() - 84 * 864e5).toISOString().slice(0, 10);
const reviews = all
  .filter(r => r.date >= cutoff)
  .map(r => ({ id: r.review_id.slice(0, 8), rating: Number(r.rating), date: r.date, text: r.review_text }));
const dateFrom = reviews.map(r => r.date).sort()[0];

const reviews_block = reviews.map(r => `[${r.id}] (${r.rating}★, ${r.date}) ${r.text}`).join('\n');
return [{ json: { review_count: reviews.length, date_from: dateFrom, date_to: dateTo, reviews_block, reviews } }];
"""

VALIDATE_JS = r"""
// Parse Step 1 JSON and check it against the rules + the real review text
function parseJson(raw, step) {
  const s = String(raw).replace(/```json|```/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  try { return JSON.parse(s.slice(a, b + 1)); }
  catch (e) { throw new Error(`${step} did not return valid JSON. Click "Execute workflow" again. Output started: ${String(raw).slice(0, 200)}`); }
}
const ins = parseJson($input.first().json.text, 'Step 1 (themes)');
const prep = $('Prepare reviews').first().json;

const norm = s => String(s).toLowerCase().replace(/[^a-z0-9₹]+/g, ' ').trim();
const texts = prep.reviews.map(r => ({ ...r, t: norm(r.text) }));
const wordSet = s => new Set(norm(s).split(' ').filter(w => w.length > 2));
const overlap = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

const problems = [];
if (!Array.isArray(ins.themes) || ins.themes.length < 3 || ins.themes.length > 5)
  problems.push(`expected 3-5 themes, got ${ins.themes?.length}`);
if (!Array.isArray(ins.top_3_themes) || ins.top_3_themes.length !== 3)
  problems.push('top_3_themes must have exactly 3 entries');

// Verbatim excerpt (max 25 words) from a real review, closest to what the LLM quoted
function excerpt(review, target) {
  const sentences = review.text.split(/(?<=[.!?])\s+/).filter(s => s.trim());
  let best = sentences[0] || review.text, bestScore = -1;
  for (const s of sentences) { const sc = overlap(target, wordSet(s)); if (sc > bestScore) { best = s; bestScore = sc; } }
  const words = best.trim().split(/\s+/);
  if (words.length <= 25) return best.trim();
  let start = 0, top = -1;
  for (let i = 0; i + 25 <= words.length; i++) {
    const sc = overlap(target, wordSet(words.slice(i, i + 25).join(' ')));
    if (sc > top) { top = sc; start = i; }
  }
  return words.slice(start, start + 25).join(' ');
}

// 1) exact match (segments split on "..." allowed)  2) else repair from the cited / closest real review
const quotes = (ins.quotes || []).slice(0, 3).map(q => {
  const parts = String(q.quote).split(/\.{3}|…/).map(norm).filter(p => p.split(' ').length >= 3);
  const exact = parts.length && texts.find(r => parts.every(p => r.t.includes(p)));
  if (exact) return { ...q, review_id: exact.id, rating: exact.rating, date: exact.date, verified: 'exact' };
  const target = wordSet(q.quote);
  const cited = texts.find(r => r.id === String(q.review_id || '').slice(0, 8));
  const src = cited || texts.reduce((a, r) => (overlap(target, wordSet(r.text)) > overlap(target, wordSet(a.text)) ? r : a), texts[0]);
  return { theme: q.theme, quote: excerpt(src, target), review_id: src.id, rating: src.rating, date: src.date,
           verified: 'repaired_from_review' };
});
const verified = quotes.filter(q => q.quote && q.quote.split(' ').length >= 5);
if (verified.length < 3) problems.push(`only ${verified.length}/3 usable quotes`);
if (!ins.fee_issue || !ins.fee_issue.category) problems.push('no fee_issue identified');

// Real counts: assign each review to the theme whose keywords it matches most
const themeKw = (ins.themes || []).map(t => (t.keywords || []).map(k => String(k).toLowerCase().trim()).filter(k => k.length > 2));
const raw = prep.reviews.map(r => ({ rating: r.rating, low: ' ' + String(r.text).toLowerCase() + ' ' }));
const stats = (ins.themes || []).map(() => ({ n: 0, ratingSum: 0, rated: 0 }));
let matched = 0;
for (const r of raw) {
  let best = -1, bestHits = 0;
  themeKw.forEach((kws, i) => { const hits = kws.filter(k => r.low.includes(k)).length; if (hits > bestHits) { bestHits = hits; best = i; } });
  if (best >= 0) { matched++; stats[best].n++; if (r.rating) { stats[best].ratingSum += r.rating; stats[best].rated++; } }
}
const total = raw.length || 1;
ins.themes = (ins.themes || []).map((t, i) => ({ ...t, review_count: stats[i].n,
  share_pct: Math.round(stats[i].n / total * 100),
  avg_rating: stats[i].rated ? Math.round(stats[i].ratingSum / stats[i].rated * 10) / 10 : null }));
ins.theme_coverage = { matched, total: raw.length, matched_pct: Math.round(matched / total * 100) };
if (ins.themes.some(t => !(t.keywords || []).length)) problems.push('some themes have no keywords');

if (problems.length) throw new Error('Step 1 validation failed: ' + problems.join('; ') + '. Click "Execute workflow" again.');

return [{ json: { ...ins, quotes: verified.slice(0, 3),
  meta: { review_count: prep.review_count, date_from: prep.date_from, date_to: prep.date_to, source: prep.source || 'GitHub CSV' } } }];
"""

FEE_FACTS_JS = r"""
// Approved, source-checked facts per fee category. The LLM may ONLY use these.
// Source: https://groww.in/pricing (checked 2026-12-06). Update facts + last_checked when re-verified.
const LIBRARY = {
  sell_side_charges: {
    topic: 'Charges deducted when you sell shares (DP charges, brokerage and statutory charges)',
    last_checked: '2026-12-06',
    source_links: [
      'https://groww.in/pricing',
      'https://groww.in/calculators/brokerage-calculator',
    ],
    facts: [
      'DP (depository participant) charges are levied per sell transaction of delivery shares; they are not listed for buy transactions.',
      'DP charge components: depository charge of Rs 3.5 (Rs 3.25 for women account holders) plus Groww charge of Rs 16.5.',
      'The Groww portion of the DP charge is Rs 0 when the debit value is below Rs 100.',
      'Equity brokerage is Rs 20 or 0.1% per executed order, whichever is lower, with a minimum of Rs 5.',
      'For equity delivery, STT is 0.1% on both buy and sell; stamp duty is 0.015% on buy.',
      'Exchange transaction charges (NSE 0.00307%, BSE 0.00375%) and SEBI turnover charge (0.0001%) apply on buy and sell.',
      '18% GST applies on brokerage, DP charges, exchange transaction charges and SEBI turnover charges.',
      'Because these charges are fixed per order or per sell transaction, they form a larger share of small-value trades.',
      'Groww provides a brokerage calculator to estimate total charges for a trade before placing it.',
    ],
  },
};

const ins = $input.first().json;
const facts = LIBRARY[ins.fee_issue.category];
if (!facts) throw new Error(`No approved facts for fee category "${ins.fee_issue.category}". Add it to the LIBRARY in this node (with official sources) and re-run.`);
return [{ json: { ...ins, fee_facts: facts } }];
"""

ASSEMBLE_JS = r"""
function parseJson(raw, step) {
  const s = String(raw).replace(/```json|```/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  try { return JSON.parse(s.slice(a, b + 1)); }
  catch (e) { throw new Error(`${step} did not return valid JSON. Click "Execute workflow" again.`); }
}
const ins = $('Fee facts library').first().json;
const pulse = $('Final pulse').first().json.pulse;
const exp = parseJson($input.first().json.text, 'Step 3 (fee explainer)');

const words = pulse.replace(/[*#>_`]/g, ' ').split(/\s+/).filter(Boolean).length;
if (words > 250) throw new Error(`Weekly pulse is ${words} words (limit 250). Click "Execute workflow" again.`);
const bullets = (exp.bullets || []).slice(0, 6);
if (bullets.length < 3) throw new Error('Fee explainer returned fewer than 3 bullets. Re-run.');

const date = $now.setZone('Asia/Kolkata').toFormat('yyyy-MM-dd');
const f = ins.fee_facts;
const record = {
  date,
  top_themes: ins.top_3_themes,
  weekly_pulse: pulse,
  identified_fee_issue: `${ins.fee_issue.name}: ${ins.fee_issue.user_confusion} (${ins.fee_issue.mention_count} mentions)`,
  explanation_bullets: bullets,
  source_links: f.source_links,
};

const explainerText =
  `${exp.title || f.topic}\n` + bullets.map(b => `• ${b}`).join('\n') +
  `\nSources:\n` + f.source_links.map(l => `- ${l}`).join('\n') +
  `\nLast checked: ${f.last_checked}`;

const plainPulse = pulse.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
const doc_text =
  `\n\n========== ${date} | Weekly Product Pulse ==========\n\n` +
  `${plainPulse}\n\n--- Fee explainer (support snippet) ---\n${explainerText}\n\n` +
  `--- Log record (JSON) ---\n${JSON.stringify(record, null, 2)}\n`;

// Minimal markdown -> HTML for email
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function mdToHtml(md) {
  return md.split('\n').map(line => {
    let l = esc(line).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(https?:\/\/\S+)/g, '<a href="$1">$1</a>');
    if (/^\s*[-•*]\s+/.test(line)) return `<li>${l.replace(/^\s*[-•*]\s+/, '')}</li>`;
    if (/^\s*\d+\.\s+/.test(line)) return `<li>${l.replace(/^\s*\d+\.\s+/, '')}</li>`;
    return l ? `<p style="margin:6px 0">${l}</p>` : '';
  }).join('\n');
}
const explainerHtml =
  `<p><b>${esc(exp.title || f.topic)}</b></p><ul>` + bullets.map(b => `<li>${esc(b)}</li>`).join('') + `</ul>` +
  `<p>Sources:<br>` + f.source_links.map(l => `<a href="${l}">${l}</a>`).join('<br>') + `</p>` +
  `<p><i>Last checked: ${f.last_checked}</i></p>`;

const email_subject = `Weekly Product Pulse + Customer Clarification — ${date}`;
const email_html =
  `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">` +
  `<h2>Weekly Product Pulse</h2>${mdToHtml(pulse)}<hr>` +
  `<h2>Customer clarification: reusable support snippet</h2>${explainerHtml}</div>`;

const approval_message =
  `Review the outputs below. Approve = append to the Google Doc log AND create a Gmail draft (nothing is sent).\n\n` +
  `TOP THEMES: ${ins.top_3_themes.join(' | ')}\n` +
  `FEE ISSUE: ${record.identified_fee_issue}\n` +
  `PULSE WORD COUNT: ${words}/250\n\n` +
  `===== WEEKLY PULSE =====\n${plainPulse}\n\n===== FEE EXPLAINER =====\n${explainerText}`;

// Payload for the web app (Respond to Webhook)
const ui = {
  meta: ins.meta, themes: ins.themes, theme_coverage: ins.theme_coverage, top_3_themes: ins.top_3_themes, quotes: ins.quotes,
  fee_issue: ins.fee_issue, key_observation: ins.key_observation,
  pulse, pulse_word_count: words,
  explainer: { title: exp.title || f.topic, bullets, source_links: f.source_links, last_checked: f.last_checked },
  email_subject, record,
};
return [{ json: { record, pulse_word_count: words, doc_text, email_subject, email_html, approval_message, ui } }];
"""

CHECK_LEN_JS = r"""
// Count pulse words; route to "Shorten pulse" if over 250
const pulse = String($input.first().json.text).replace(/```(markdown)?/g, '').trim();
const words = pulse.replace(/[*#>_`]/g, ' ').split(/\s+/).filter(Boolean).length;
return [{ json: { pulse, words, too_long: words > 250 } }];
"""

FINAL_PULSE_JS = r"""
// Arrives either straight from "Check pulse length" or from "Shorten pulse"
const j = $input.first().json;
const pulse = j.pulse !== undefined ? j.pulse : String(j.text).replace(/```(markdown)?/g, '').trim();
const words = pulse.replace(/[*#>_`]/g, ' ').split(/\s+/).filter(Boolean).length;
return [{ json: { pulse, words } }];
"""

BUILD_DOC_JS = r"""
// Build one formatted Google Doc entry (Docs API batchUpdate requests), appended at the end of the doc.
const a = $('Assemble outputs').first().json;
const rec = a.record, ui = a.ui, meta = ui.meta || {};
const fromApp = $('APPROVAL - wait for app').isExecuted;
const decision = fromApp ? ($('APPROVAL - wait for app').first().json.body || {}) : {};
const approver = decision.approver_name || (fromApp ? 'web app' : 'email approval');
const when = $now.setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm') + ' IST';

const content = ($input.first().json.body || {}).content || [];
const L = Math.max(1, (content.length ? content[content.length - 1].endIndex : 2) - 1); // before the doc's final newline

let T = '';
const paras = [], bold = [], italic = [], gray = [], small = [], mono = [], links = [], lists = [];
let list = null;
function closeList() { if (list) { lists.push(list); list = null; } }
function para(text, o = {}) {
  let plain = '';
  const b = [];
  if (o.raw) plain = text;
  else text.split(/(\*\*[^*]+\*\*)/).forEach(seg => {
    if (/^\*\*[^*]+\*\*$/.test(seg)) { const s0 = plain.length; plain += seg.slice(2, -2); b.push([s0, plain.length]); }
    else plain += seg;
  });
  plain = plain.replace(/\s+$/, '') || ' ';
  const start = T.length + 1;
  T += '\n' + plain;
  const s = L + start, e = s + plain.length;
  if (o.style) paras.push([s, e, o.style]);
  b.forEach(([x, y]) => bold.push([s + x, s + y]));
  if (o.bold) bold.push([s, e]);
  if (o.boldUntil) bold.push([s, s + o.boldUntil]);
  if (o.italic) italic.push([s, e]);
  if (o.gray) gray.push([s, e]);
  if (o.small) small.push([s, e]);
  if (o.mono) mono.push([s, e]);
  if (o.link) links.push([s, e, o.link]);
  if (o.list) {
    if (!list || list.preset !== o.list) { closeList(); list = { preset: o.list, s, e }; } else list.e = e;
  } else closeList();
}
const BUL = 'BULLET_DISC_CIRCLE_SQUARE', NUM = 'NUMBERED_DECIMAL_ALPHA_ROMAN';

// ---- 1. Title + meta
para(`Weekly Product Pulse — ${rec.date}`, { style: 'HEADING_1' });
para(`${meta.review_count ?? '?'} reviews · ${meta.date_from ?? ''} to ${meta.date_to ?? ''} · Source: ${meta.source ?? 'Google Play'} · Approved by ${approver} on ${when}`, { italic: true, gray: true, small: true, raw: true });

// ---- 2. At a glance
para('At a glance', { style: 'HEADING_2' });
const byName = n => (ui.themes || []).find(t => t.name.toLowerCase() === String(n).toLowerCase()) || {};
(rec.top_themes || []).forEach(n => {
  const t = byName(n);
  const stats = t.review_count != null ? ` — ${t.review_count} reviews (${t.share_pct}%), avg ${t.avg_rating ?? '–'}★` : '';
  para(`**${n}**${stats}`, { list: NUM });
});
const feeName = String(rec.identified_fee_issue).split(':')[0];
para(`Fee issue: **${feeName}**`, { list: BUL });
para(`Pulse length: ${ui.pulse_word_count ?? '?'} / 250 words`, { list: BUL });

// ---- 3. Weekly pulse (markdown -> doc structure)
para('Weekly pulse', { style: 'HEADING_2' });
for (const raw of String(rec.weekly_pulse).split('\n')) {
  const line = raw.trim().replace(/^>\s*/, '');
  if (!line) continue;
  let m;
  if ((m = line.match(/^#{1,6}\s+(.*)$/)) || (m = line.match(/^\*\*([^*]+)\*\*:?$/))) para(m[1].replace(/\*\*/g, '').replace(/:$/, ''), { style: 'HEADING_3' });
  else if ((m = line.match(/^[-*•]\s+(.*)$/))) para(m[1], { list: BUL });
  else if ((m = line.match(/^\d+[.)]\s+(.*)$/))) para(m[1], { list: NUM });
  else para(line);
}

// ---- 4. Fee issue + explainer
para('Fee issue identified', { style: 'HEADING_2' });
para(rec.identified_fee_issue, { raw: true, boldUntil: feeName.length });
para('Fee explainer (customer support snippet)', { style: 'HEADING_2' });
para(ui.explainer?.title || 'How charges work', { bold: true, raw: true });
(rec.explanation_bullets || []).forEach(b => para(b, { list: BUL, raw: true }));
para('Official sources', { bold: true, raw: true });
(rec.source_links || []).forEach(u => para(u, { list: BUL, link: u, raw: true }));
para(`Last checked: ${ui.explainer?.last_checked ?? ''}`, { italic: true, gray: true, raw: true });

// ---- 5. Log record (JSON)
para('Log record (JSON)', { style: 'HEADING_2' });
para(JSON.stringify(rec, null, 2), { mono: true, small: true, gray: true, raw: true });
para(' ');
closeList();

// ---- requests
const R = (s, e) => ({ startIndex: s, endIndex: e });
const all = R(L, L + T.length), ours = R(L + 1, L + T.length);
const requests = [
  { insertText: { location: { index: L }, text: T } },
  { deleteParagraphBullets: { range: ours } },
  { updateParagraphStyle: { range: ours, paragraphStyle: { namedStyleType: 'NORMAL_TEXT', indentStart: { magnitude: 0, unit: 'PT' }, indentFirstLine: { magnitude: 0, unit: 'PT' } }, fields: 'namedStyleType,indentStart,indentFirstLine' } },
  { updateTextStyle: { range: all, textStyle: {}, fields: 'bold,italic,underline,weightedFontFamily,fontSize,foregroundColor,link' } },
];
paras.forEach(([s, e, st]) => requests.push({ updateParagraphStyle: { range: R(s, e), paragraphStyle: { namedStyleType: st }, fields: 'namedStyleType' } }));
lists.forEach(l => requests.push({ createParagraphBullets: { range: R(l.s, l.e), bulletPreset: l.preset } }));
const ts = (arr, textStyle, fields) => arr.forEach(([s, e]) => { if (e > s) requests.push({ updateTextStyle: { range: R(s, e), textStyle, fields } }); });
ts(bold, { bold: true }, 'bold');
ts(italic, { italic: true }, 'italic');
ts(gray, { foregroundColor: { color: { rgbColor: { red: 0.4, green: 0.4, blue: 0.4 } } } }, 'foregroundColor');
ts(small, { fontSize: { magnitude: 9, unit: 'PT' } }, 'fontSize');
ts(mono, { weightedFontFamily: { fontFamily: 'Roboto Mono' } }, 'weightedFontFamily');
links.forEach(([s, e, url]) => requests.push({ updateTextStyle: { range: R(s, e), textStyle: { link: { url } }, fields: 'link' } }));

return [{ json: { requests } }];
"""

SAVED_JS = r"""
const cfg = $('Config').first().json;
const decision = $('APPROVAL - wait for app').isExecuted ? ($('APPROVAL - wait for app').first().json.body || {}) : {};
return [{ json: { status: 'saved', approver_name: decision.approver_name || null, draft_to: decision.draft_to || null, date: $('Assemble outputs').first().json.record.date,
  doc_url: `https://docs.google.com/document/d/${cfg.doc_id}/edit`,
  draft_id: $input.first().json.id || null } }];
"""

# ---------------------------------------------------------------- Prompts

STEP1_PROMPT = """=You are a product analyst for Groww, an Indian stock and mutual fund investing app.
Below are {{ $json.review_count }} Google Play reviews from {{ $json.date_from }} to {{ $json.date_to }}.
Each line is: [review_id] (rating, date) review text.

Tasks:
1. Cluster the reviews into AT MOST 5 themes. For each: name (max 5 words), description (1 sentence), sentiment (negative / mixed / positive), and keywords: 6-12 lowercase words or short phrases that appear literally in reviews of that theme (e.g. "withdraw", "customer care", "brokerage"). Keywords are used to count matching reviews, so make them specific to the theme.
2. Pick the top 3 themes by volume and severity of user pain.
3. Pick exactly 3 user quotes, one per top theme. Each quote MUST be copied EXACTLY from one review: a contiguous piece of 10-25 words, same spelling and punctuation. Do not paraphrase, correct, translate or merge reviews. Include its review_id.
4. Identify the single most recurring confusion about a fee or charge. category must be one of:
   "sell_side_charges" (DP charges / brokerage / statutory charges deducted when selling shares, amount credited lower than expected),
   "mtf_interest", "ddpi_fee", "auto_square_off_charge", "other".
   Give: name, user_confusion (1 sentence: what users misunderstand), mention_count (approx), evidence_review_ids (2 ids).
5. key_observation: 1-2 sentences on what is going wrong or trending.

Return ONLY valid JSON (no markdown fences, no commentary) in exactly this shape:
{"themes":[{"name":"","description":"","sentiment":"","keywords":["",""]}],"top_3_themes":["","",""],"quotes":[{"theme":"","review_id":"","quote":""}],"fee_issue":{"category":"","name":"","user_confusion":"","mention_count":0,"evidence_review_ids":["",""]},"key_observation":""}

REVIEWS:
{{ $json.reviews_block }}"""

STEP2_PROMPT = """=Write the internal "Weekly Product Pulse" for Groww's product team using ONLY the insights JSON below.

HARD LIMIT: 170-220 words in total (count them). Keep every line short. Use Markdown with exactly these sections and nothing else:

**Weekly Product Pulse: Groww ({{ $json.meta.date_from }} to {{ $json.meta.date_to }}, {{ $json.meta.review_count }} reviews)**

**Top themes**
- 3 bullets: theme name, then a summary of max 12 words with its review count, share % and average rating (from the JSON).

**What users are saying**
- The 3 quotes copied exactly, in double quotes, each followed by (theme, rating★).

**Key observation**
- 1-2 sentences, max 35 words.

**Action ideas**
1. 3 numbered, specific ideas for the product team, max 18 words each (one must address the fee issue).

No preamble or sign-off.

INSIGHTS JSON:
{{ JSON.stringify({ themes: $json.themes.map(t => ({ name: t.name, description: t.description, sentiment: t.sentiment, review_count: t.review_count, share_pct: t.share_pct, avg_rating: t.avg_rating })), top_3_themes: $json.top_3_themes, quotes: $json.quotes, fee_issue: $json.fee_issue, key_observation: $json.key_observation }) }}"""

SHORTEN_PROMPT = """=The weekly pulse below is {{ $json.words }} words. Rewrite it to 180-220 words.
Keep the same Markdown headings and structure, keep all 3 quotes exactly as written (same words, in double quotes), keep 3 themes and 3 action ideas. Shorten summaries and ideas instead.
Return only the rewritten pulse, no preamble.

PULSE:
{{ $json.pulse }}"""

STEP3_PROMPT = """=Write a customer-facing explainer for a support team snippet.

Topic: {{ $('Fee facts library').first().json.fee_facts.topic }}
What users are confused about (from reviews): {{ $('Fee facts library').first().json.fee_issue.user_confusion }}

Rules:
- Use ONLY the APPROVED FACTS below. Do not add any number, rule, claim or source that is not in them.
- Neutral, facts-only tone. No marketing, no apology, no opinion, no investment advice, no recommendation.
- Every bullet must restate one or more APPROVED FACTS in plain English. Nothing else.
- Do NOT explain why charges exist, do NOT say whether fees are or are not "hidden", do NOT say what can or cannot be shown in the app, do NOT defend or criticise Groww.
- 4 to 6 bullet points. Each bullet is one sentence of at most 30 words, for a retail investor.
- The first bullet should state which charges apply when shares are sold (this is what users are confused about).

Return ONLY valid JSON (no markdown fences): {"title":"","bullets":["",""]}

APPROVED FACTS:
{{ $('Fee facts library').first().json.fee_facts.facts.map(f => '- ' + f).join('\\n') }}"""

# ---------------------------------------------------------------- Nodes


def node(name, ntype, version, pos, params, **extra):
    n = {"parameters": params, "id": str(uuid.uuid4()), "name": name, "type": ntype,
         "typeVersion": version, "position": pos}
    n.update(extra)
    return n


def chain(name, prompt, pos):
    return node(name, "@n8n/n8n-nodes-langchain.chainLlm", 1.5, pos,
                {"promptType": "define", "text": prompt})


def code(name, js, pos):
    return node(name, "n8n-nodes-base.code", 2, pos, {"jsCode": js.strip()})


A = "={{ $('Assemble outputs').first().json"
nodes = [
    node("Run manually", "n8n-nodes-base.manualTrigger", 1, [0, 0], {}),
    node("Every Monday 09:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 200],
         {"rule": {"interval": [{"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 9}]}}),
    node("Run from app (webhook)", "n8n-nodes-base.webhook", 2, [0, 400], {
        "httpMethod": "POST", "path": "weekly-pulse-run", "authentication": "headerAuth",
        "responseMode": "responseNode", "options": {},
    }, webhookId=str(uuid.uuid4())),
    node("Config", "n8n-nodes-base.set", 3.4, [220, 100], {
        "assignments": {"assignments": [
            {"id": str(uuid.uuid4()), "name": "csv_url", "value": CSV_URL, "type": "string"},
            {"id": str(uuid.uuid4()), "name": "doc_id", "value": DOC_ID, "type": "string"},
            {"id": str(uuid.uuid4()), "name": "approver_email", "value": "PASTE_YOUR_EMAIL_HERE", "type": "string"},
        ]},
        "options": {},
    }),
    node("Fetch reviews CSV", "n8n-nodes-base.httpRequest", 4.2, [440, 100], {
        "url": "={{ $json.csv_url }}",
        "options": {"response": {"response": {"responseFormat": "text", "outputPropertyName": "data"}}},
    }),
    code("Prepare reviews", PREPARE_JS, [660, 100]),
    chain("Step 1 - Themes & fee issue", STEP1_PROMPT, [880, 100]),
    code("Validate insights", VALIDATE_JS, [1240, 100]),
    code("Fee facts library", FEE_FACTS_JS, [1460, 100]),
    chain("Step 2 - Weekly pulse", STEP2_PROMPT, [1680, 100]),
    code("Check pulse length", CHECK_LEN_JS, [2040, 100]),
    node("Over 250 words?", "n8n-nodes-base.if", 2.2, [2260, 100], {
        "conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
            "conditions": [{"id": str(uuid.uuid4()), "leftValue": "={{ $json.too_long }}",
                            "rightValue": True,
                            "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
            "combinator": "and",
        },
        "looseTypeValidation": True,
        "options": {},
    }),
    chain("Shorten pulse", SHORTEN_PROMPT, [2480, 0]),
    code("Final pulse", FINAL_PULSE_JS, [2840, 100]),
    chain("Step 3 - Fee explainer", STEP3_PROMPT, [3060, 100]),
    code("Assemble outputs", ASSEMBLE_JS, [3420, 100]),
    node("Gemini Chat Model", "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", 1, [2000, 400],
         {"modelName": GEMINI_MODEL, "options": {"temperature": 0.2, "maxOutputTokens": 4096}}),
    node("From app?", "n8n-nodes-base.if", 2.2, [3640, 100], {
        "conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
            "conditions": [{"id": str(uuid.uuid4()), "leftValue": "={{ $('Run from app (webhook)').isExecuted }}",
                            "rightValue": True,
                            "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
            "combinator": "and",
        },
        "looseTypeValidation": True,
        "options": {},
    }),
    node("Send results to app", "n8n-nodes-base.respondToWebhook", 1.1, [3860, -40], {
        "respondWith": "json",
        "responseBody": "={{ JSON.stringify({ ...$json.ui, resume_url: $execution.resumeUrl, execution_id: $execution.id }) }}",
        "options": {},
    }),
    node("APPROVAL - wait for app", "n8n-nodes-base.wait", 1.1, [4080, -40], {
        "resume": "webhook", "httpMethod": "POST", "responseMode": "lastNode",
        "limitWaitTime": True, "limitType": "afterTimeInterval", "resumeAmount": 2, "resumeUnit": "hours",
        "options": {},
    }, webhookId=str(uuid.uuid4())),
    node("APPROVAL - email me", "n8n-nodes-base.gmail", 2.1, [3860, 240], {
        "operation": "sendAndWait",
        "sendTo": "={{ $('Config').first().json.approver_email }}",
        "subject": "=[Approval needed] {{ $json.email_subject }}",
        "message": "={{ $json.approval_message }}",
        "approvalOptions": {"values": {"approvalType": "double",
                                       "approveLabel": "Approve: save to Doc + create draft",
                                       "disapproveLabel": "Reject"}},
        "options": {},
    }, webhookId=str(uuid.uuid4())),
    node("Approved?", "n8n-nodes-base.if", 2.2, [4300, 100], {
        "conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
            "conditions": [{"id": str(uuid.uuid4()), "leftValue": "={{ $json.data?.approved ?? $json.body?.approved ?? false }}",
                            "rightValue": True,
                            "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
            "combinator": "and",
        },
        "looseTypeValidation": True,
        "options": {},
    }),
    node("Read Doc end", "n8n-nodes-base.httpRequest", 4.2, [4520, 0], {
        "url": "=https://docs.googleapis.com/v1/documents/{{ $('Config').first().json.doc_id }}",
        "authentication": "predefinedCredentialType", "nodeCredentialType": "googleDocsOAuth2Api",
        "sendQuery": True, "queryParameters": {"parameters": [{"name": "fields", "value": "body/content/endIndex"}]},
        "options": {},
    }),
    code("Build Doc entry", BUILD_DOC_JS, [4740, 0]),
    node("Append to Google Doc", "n8n-nodes-base.httpRequest", 4.2, [4960, 0], {
        "method": "POST",
        "url": "=https://docs.googleapis.com/v1/documents/{{ $('Config').first().json.doc_id }}:batchUpdate",
        "authentication": "predefinedCredentialType", "nodeCredentialType": "googleDocsOAuth2Api",
        "sendBody": True, "specifyBody": "json",
        "jsonBody": "={{ JSON.stringify({ requests: $json.requests }) }}",
        "options": {},
    }),
    node("Create Gmail draft", "n8n-nodes-base.gmail", 2.1, [5180, 0], {
        "resource": "draft",
        "subject": A + ".email_subject }}",
        "emailType": "html",
        "message": A + ".email_html }}",
        "options": {"sendTo": "={{ $('APPROVAL - wait for app').isExecuted ? ($('APPROVAL - wait for app').first().json.body?.draft_to || '') : '' }}"},
    }),
    code("Saved result", SAVED_JS, [5400, 0]),
    node("Rejected - nothing saved", "n8n-nodes-base.set", 3.4, [4520, 220], {
        "assignments": {"assignments": [
            {"id": str(uuid.uuid4()), "name": "status", "value": "rejected", "type": "string"}]},
        "options": {},
    }),
    node("Sticky - how to run", "n8n-nodes-base.stickyNote", 1, [-40, -320], {
        "content": "## Weekly Product Pulse (Groww)\n1. Set **approver_email** in **Config**\n"
                   "2. Select credentials on: Run from app (Header Auth), Gemini Chat Model, APPROVAL - email me, Read Doc end + Append to Google Doc (Google Docs OAuth2), Create Gmail draft\n"
                   "3. Publish the workflow (needed for the web app webhook)\n\n"
                   "**Approval gate**: from the web app = APPROVAL - wait for app (Approve/Reject buttons). "
                   "Manual or scheduled runs = APPROVAL - email me. Nothing is written or drafted until approved. Emails are never sent.",
        "height": 240, "width": 520,
    }),
]


def link(to, idx=0, kind="main"):
    return {"node": to, "type": kind, "index": idx}


connections = {
    "Run manually": {"main": [[link("Config")]]},
    "Every Monday 09:00": {"main": [[link("Config")]]},
    "Run from app (webhook)": {"main": [[link("Config")]]},
    "Config": {"main": [[link("Fetch reviews CSV")]]},
    "Fetch reviews CSV": {"main": [[link("Prepare reviews")]]},
    "Prepare reviews": {"main": [[link("Step 1 - Themes & fee issue")]]},
    "Step 1 - Themes & fee issue": {"main": [[link("Validate insights")]]},
    "Validate insights": {"main": [[link("Fee facts library")]]},
    "Fee facts library": {"main": [[link("Step 2 - Weekly pulse")]]},
    "Step 2 - Weekly pulse": {"main": [[link("Check pulse length")]]},
    "Check pulse length": {"main": [[link("Over 250 words?")]]},
    "Over 250 words?": {"main": [[link("Shorten pulse")], [link("Final pulse")]]},
    "Shorten pulse": {"main": [[link("Final pulse")]]},
    "Final pulse": {"main": [[link("Step 3 - Fee explainer")]]},
    "Step 3 - Fee explainer": {"main": [[link("Assemble outputs")]]},
    "Assemble outputs": {"main": [[link("From app?")]]},
    "From app?": {"main": [[link("Send results to app")], [link("APPROVAL - email me")]]},
    "Send results to app": {"main": [[link("APPROVAL - wait for app")]]},
    "APPROVAL - wait for app": {"main": [[link("Approved?")]]},
    "APPROVAL - email me": {"main": [[link("Approved?")]]},
    "Approved?": {"main": [[link("Read Doc end")], [link("Rejected - nothing saved")]]},
    "Read Doc end": {"main": [[link("Build Doc entry")]]},
    "Build Doc entry": {"main": [[link("Append to Google Doc")]]},
    "Append to Google Doc": {"main": [[link("Create Gmail draft")]]},
    "Create Gmail draft": {"main": [[link("Saved result")]]},
    "Gemini Chat Model": {"ai_languageModel": [[
        link("Step 1 - Themes & fee issue", kind="ai_languageModel"),
        link("Step 2 - Weekly pulse", kind="ai_languageModel"),
        link("Shorten pulse", kind="ai_languageModel"),
        link("Step 3 - Fee explainer", kind="ai_languageModel"),
    ]]},
}

workflow = {
    "name": "Weekly Product Pulse - Groww",
    "nodes": nodes,
    "connections": connections,
    "settings": {"executionOrder": "v1", "timezone": "Asia/Kolkata"},
    "pinData": {},
}

if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(workflow, indent=2, ensure_ascii=False))
    print(f"wrote {OUT}")
