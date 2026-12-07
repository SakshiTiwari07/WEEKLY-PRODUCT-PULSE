// Client-side review data: parse, filter and compute the deterministic stats shown on the Insights step.
// Theme clustering, quotes, the pulse and the fee explainer come from the n8n workflow (Gemini).

export type Review = { id: string; date: string; rating: number | null; text: string; thumbs: number };

export const SAMPLE_URL = "/sample-reviews.csv";

export const DATASET_URL =
  process.env.NEXT_PUBLIC_DATASET_URL ||
  "https://raw.githubusercontent.com/SakshiTiwari07/WEEKLY-PRODUCT-PULSE/main/data/reviews_clean.csv";

/** Most recent reviews sent to the model per run (keeps the prompt within limits). */
export const MAX_REVIEWS = 2500;

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}

const COLS = {
  text: /^(review_?text|content|review|text|comment|body|review_body)$/i,
  rating: /^(rating|score|stars?|star_rating|review_rating)$/i,
  date: /^(date|at|review_?date|timestamp|created_?at|time|review_?time)$/i,
  id: /^(review_?id|id)$/i,
  thumbs: /^(thumbs_?up(_?count)?|likes|helpful)$/i,
};

export type ParsedReviews = {
  reviews: Review[];
  hasDates: boolean;
  hasRatings: boolean;
  columns: string[];
  detected: { text: string; rating: string | null; date: string | null };
  skipped: number;
};

export function toReviews(csvText: string): ParsedReviews {
  const [header = [], ...rows] = parseCSV(csvText);
  const find = (re: RegExp) => header.findIndex((h) => re.test(h.trim()));
  const ti = find(COLS.text), ri = find(COLS.rating), di = find(COLS.date), ii = find(COLS.id), ui = find(COLS.thumbs);
  if (ti < 0) throw new Error(`We couldn't find a review text column. Name it "review_text", "content", "review" or "text". Your columns: ${header.join(", ") || "(none)"}.`);
  const reviews: Review[] = [];
  let skipped = 0;
  rows.forEach((r, n) => {
    const text = (r[ti] || "").replace(/\s+/g, " ").trim();
    if (text.split(" ").length < 3) { skipped++; return; }
    const rating = ri >= 0 ? Math.round(Number(r[ri])) : NaN;
    let date = "";
    if (di >= 0 && r[di]) { const t = Date.parse(r[di]); if (!Number.isNaN(t)) date = new Date(t).toISOString().slice(0, 10); }
    reviews.push({
      id: (ii >= 0 && r[ii] ? r[ii] : `u${String(n).padStart(6, "0")}`).slice(0, 8),
      date,
      rating: rating >= 1 && rating <= 5 ? rating : null,
      text,
      thumbs: ui >= 0 ? Number(r[ui]) || 0 : 0,
    });
  });
  return {
    reviews,
    hasDates: reviews.some((r) => r.date),
    hasRatings: reviews.some((r) => r.rating),
    columns: header,
    detected: { text: header[ti], rating: ri >= 0 ? header[ri] : null, date: di >= 0 ? header[di] : null },
    skipped,
  };
}

export type RatingFilter = "all" | "low" | "mid" | "high";
export const RATING_LABEL: Record<RatingFilter, string> = { all: "All ratings", low: "1–2 ★", mid: "3 ★", high: "4–5 ★" };

export function filterReviews(all: Review[], weeks: number, rating: RatingFilter): Review[] {
  const newest = all.reduce((m, r) => (r.date > m ? r.date : m), "");
  const cutoff = newest ? new Date(Date.parse(newest) - weeks * 7 * 864e5).toISOString().slice(0, 10) : "";
  return all
    .filter((r) => !cutoff || !r.date || r.date > cutoff)
    .filter((r) => rating === "all" || (r.rating != null && (rating === "low" ? r.rating <= 2 : rating === "mid" ? r.rating === 3 : r.rating >= 4)))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, MAX_REVIEWS);
}

// ---------------------------------------------------------------- stats

export function avgRating(rs: Review[]): number | null {
  const rated = rs.filter((r) => r.rating != null);
  return rated.length ? Math.round((rated.reduce((s, r) => s + (r.rating as number), 0) / rated.length) * 10) / 10 : null;
}

export function starSplit(rs: Review[]) {
  const counts = [5, 4, 3, 2, 1].map((star) => ({ star, n: rs.filter((r) => r.rating === star).length }));
  const rated = counts.reduce((s, c) => s + c.n, 0) || 1;
  const happy = Math.round(((counts[0].n + counts[1].n) / rated) * 100);
  const unhappy = Math.round(((counts[3].n + counts[4].n) / rated) * 100);
  return { counts, happy, unhappy, rated };
}

function weekStart(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export function weekly(rs: Review[]) {
  const map = new Map<string, { n: number; sum: number; rated: number }>();
  for (const r of rs) {
    if (!r.date) continue;
    const w = weekStart(r.date);
    const e = map.get(w) || { n: 0, sum: 0, rated: 0 };
    e.n++;
    if (r.rating != null) { e.sum += r.rating; e.rated++; }
    map.set(w, e);
  }
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, e]) => ({ week, n: e.n, avg: e.rated ? Math.round((e.sum / e.rated) * 100) / 100 : null }));
}

// Fee / charge categories (first match wins, most specific first)
export const FEE_CATEGORIES = [
  { key: "mtf_interest", label: "MTF interest and pledge charges", re: /\bmtf\b|pledg|margin (?:interest|funding)/ },
  { key: "ddpi_fee", label: "Account opening, maintenance and DDPI charges", re: /\bamc\b|maintenance (?:charge|fee)|account opening (?:charge|fee)|\bddpi\b|annual (?:charge|fee)/ },
  { key: "auto_square_off_charge", label: "Auto square-off and late-payment charges", re: /square.?off (?:charge|fee)|auto square|penalt|delayed payment/ },
  { key: "mutual_fund", label: "Mutual fund charges (exit load, expense ratio)", re: /exit load|expense ratio|\bter\b/ },
  { key: "sell_side_charges", label: "Brokerage, DP and other charges on stock trades", re: /brokerage|brokrage|\bdp\b|deduction|hidden (?:charge|fee|cost)|\bstt\b|stamp duty|transaction charge|contract note|\bcharge[sd]?\b|\bfees?\b/,
    strong: /brokerage|brokrage|\bdp\b|deduction|hidden (?:charge|fee|cost)|\bstt\b|transaction charge|contract note|charges? (?:on|while|when|after) sell/ },
] as const;

const CONFUSION = /confus|hidden|unclear|not clear|not shown|not showing|without (?:any )?(?:info|notice|reason|consent)|\bwhy\b|surpris|unexpected|deduct|\bcut\b|extra|too (?:much|high)|loot|scam|cheat|less than|lower than/;

export function feeBreakdown(rs: Review[]) {
  const buckets = FEE_CATEGORIES.map((c) => ({ ...c, reviews: [] as Review[] }));
  for (const r of rs) {
    const low = r.text.toLowerCase();
    const b = buckets.find((c) => c.re.test(low));
    if (b) b.reviews.push(r);
  }
  return buckets
    .map((b) => {
      const confused = b.reviews.filter((r) => CONFUSION.test(r.text.toLowerCase())).length;
      const strong: RegExp = "strong" in b ? (b as { strong: RegExp }).strong : b.re;
      const evidence = [...b.reviews]
        .filter((r) => r.text.length >= 60 && CONFUSION.test(r.text.toLowerCase()) && strong.test(r.text.toLowerCase()))
        .sort((a, z) => z.thumbs - a.thumbs || z.text.length - a.text.length)
        .slice(0, 2);
      return { key: b.key, label: b.label, n: b.reviews.length, confused, evidence };
    })
    .sort((a, b) => b.n - a.n);
}

export function trimQuote(text: string, max = 220): string {
  return text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, "") + " …";
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
