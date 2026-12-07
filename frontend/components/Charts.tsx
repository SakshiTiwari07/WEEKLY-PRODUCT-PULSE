import type { Theme } from "@/lib/types";
import { fmtDate, trimQuote, type Review } from "@/lib/reviews";

/* ------------------------------------------------------------------ Theme map
   Single series (review count per theme): one hue, value at the tip, hover detail. */
export function ThemeMap({ themes, top3 }: { themes: Theme[]; top3: string[] }) {
  const rows = [...themes].sort((a, b) => (b.review_count ?? 0) - (a.review_count ?? 0));
  const max = Math.max(1, ...rows.map((t) => t.review_count ?? 0));
  const rank = (name: string) => top3.findIndex((t) => t.toLowerCase() === name.toLowerCase());
  return (
    <ul className="hbars" aria-label="Reviews per theme">
      {rows.map((t) => {
        const n = t.review_count ?? 0;
        const r = rank(t.name);
        return (
          <li key={t.name} className="hbar" tabIndex={0}
            aria-label={`${t.name}: ${n} reviews, ${t.share_pct ?? 0}% of reviews, average ${t.avg_rating ?? "n/a"} stars${r >= 0 ? `, ranked number ${r + 1}` : ""}`}>
            <div className="hbar-head">
              <span className="hbar-name">{t.name}{r >= 0 && <span className="rank">#{r + 1}</span>}</span>
              <span className="hbar-meta">
                <b>{n}</b> · {t.share_pct ?? 0}% · {t.avg_rating != null ? `${t.avg_rating}★` : "–"}
              </span>
            </div>
            <div className="track"><div className="fill s1" style={{ width: `${(n / max) * 100}%` }} /></div>
            <div className="tip" role="tooltip">
              <b>{t.name}</b>
              {t.description && <div>{t.description}</div>}
              {t.keywords?.length ? <div className="muted">Matched on: {t.keywords.slice(0, 8).join(", ")}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ Star split
   Diverging: red arm (1–2★) ↔ gray midpoint (3★) ↔ blue arm (4–5★). Labels carry identity. */
const STAR_FILL: Record<number, string> = { 5: "var(--div-pos-2)", 4: "var(--div-pos-1)", 3: "var(--div-mid)", 2: "var(--div-neg-1)", 1: "var(--div-neg-2)" };

export function StarSplit({ counts, total }: { counts: { star: number; n: number }[]; total: number }) {
  const max = Math.max(1, ...counts.map((c) => c.n));
  return (
    <ul className="stars" aria-label="Reviews by star rating">
      {counts.map((c) => (
        <li key={c.star} className="star-row" tabIndex={0} aria-label={`${c.star} stars: ${c.n} reviews, ${Math.round((c.n / (total || 1)) * 100)}%`}>
          <span className="star-k">{c.star}★</span>
          <div className="track"><div className="fill" style={{ width: `${(c.n / max) * 100}%`, background: STAR_FILL[c.star] }} /></div>
          <span className="star-v">{c.n.toLocaleString("en-IN")}</span>
          <div className="tip" role="tooltip">{c.star}★ · {c.n.toLocaleString("en-IN")} reviews · {Math.round((c.n / (total || 1)) * 100)}%</div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Weekly: two separate charts (no dual axis) */
type Week = { week: string; n: number; avg: number | null };
const W = 520, H = 170, PAD = { l: 34, r: 10, t: 12, b: 26 };

function xScale(i: number, count: number) {
  const inner = W - PAD.l - PAD.r;
  return PAD.l + (inner / count) * (i + 0.5);
}

export function WeeklyVolume({ weeks }: { weeks: Week[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.n));
  const inner = H - PAD.t - PAD.b;
  const band = (W - PAD.l - PAD.r) / Math.max(1, weeks.length);
  const bw = Math.min(24, band * 0.6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Reviews per week, ${weeks.length} weeks, peak ${max}`}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + inner * (1 - f)} y2={PAD.t + inner * (1 - f)} className="grid" />
          <text x={PAD.l - 6} y={PAD.t + inner * (1 - f) + 4} className="axis" textAnchor="end">{Math.round(max * f)}</text>
        </g>
      ))}
      {weeks.map((w, i) => {
        const h = (w.n / max) * inner;
        const x = xScale(i, weeks.length);
        return (
          <g key={w.week} className="col" tabIndex={0} aria-label={`Week of ${fmtDate(w.week)}: ${w.n} reviews`}>
            <rect x={x - band / 2} y={PAD.t} width={band} height={inner} className="hit" />
            <path d={`M${x - bw / 2},${PAD.t + inner} V${PAD.t + inner - h + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${PAD.t + inner} Z`} className="vbar" />
            <text x={x} y={PAD.t + inner - h - 6} className="val" textAnchor="middle">{w.n}</text>
            {(i % 2 === 0 || weeks.length <= 7) && <text x={x} y={H - 8} className="axis" textAnchor="middle">{fmtDate(w.week)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function WeeklyRating({ weeks }: { weeks: Week[] }) {
  const pts = weeks.map((w, i) => ({ ...w, i })).filter((w) => w.avg != null);
  const inner = H - PAD.t - PAD.b;
  const y = (v: number) => PAD.t + inner * (1 - (v - 1) / 4);
  const path = pts.map((p, k) => `${k ? "L" : "M"}${xScale(p.i, weeks.length)},${y(p.avg as number)}`).join(" ");
  const band = (W - PAD.l - PAD.r) / Math.max(1, weeks.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Average star rating per week, scale 1 to 5">
      {[1, 2, 3, 4, 5].map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid" />
          <text x={PAD.l - 6} y={y(v) + 4} className="axis" textAnchor="end">{v}★</text>
        </g>
      ))}
      <path d={path} className="line" />
      {pts.map((p) => {
        const x = xScale(p.i, weeks.length);
        return (
          <g key={p.week} className="col" tabIndex={0} aria-label={`Week of ${fmtDate(p.week)}: average ${p.avg} stars`}>
            <rect x={x - band / 2} y={PAD.t} width={band} height={inner} className="hit" />
            <circle cx={x} cy={y(p.avg as number)} r={4} className="dot" />
            <text x={x} y={y(p.avg as number) - 10} className="val" textAnchor="middle">{(p.avg as number).toFixed(1)}</text>
            {(p.i % 2 === 0 || weeks.length <= 7) && <text x={x} y={H - 8} className="axis" textAnchor="middle">{fmtDate(p.week)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(...values), min = Math.min(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 80},${22 - ((v - min) / (max - min || 1)) * 20}`).join(" ");
  return <svg viewBox="0 0 80 24" className="spark" aria-hidden><polyline points={pts} /></svg>;
}

/* ------------------------------------------------------------------ Fee confusion panel */
export type FeeRow = { key: string; label: string; n: number; confused: number; evidence: Review[] };

export function FeePanel({ rows, selectedKey }: { rows: FeeRow[]; selectedKey: string }) {
  const sel = rows.find((r) => r.key === selectedKey) || rows[0];
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!sel) return <p className="muted">No fee or charge mentions in these reviews.</p>;
  const share = sel.n ? Math.round((sel.confused / sel.n) * 100) : 0;
  return (
    <div className="fee-grid">
      <div className="fee-hero">
        <div className="big">{sel.n}</div>
        <div className="fee-title">{sel.label}</div>
        <p className="muted">{sel.confused} of these reviews ({share}%) use confusion or complaint words.</p>
        <div className="track thick" aria-label={`Confusion share ${share}%`}><div className="fill warm" style={{ width: `${share}%` }} /></div>
        <span className="muted small">Confusion share</span>
      </div>
      <div>
        <ul className="fee-list" aria-label="Reviews mentioning each charge">
          {rows.map((r) => (
            <li key={r.key} className={r.key === sel.key ? "sel" : ""}>
              <span>{r.label}{r.key === sel.key && <span className="rank warm-tag">Selected</span>}</span>
              <div className="track"><div className={`fill ${r.key === sel.key ? "warm" : "dim"}`} style={{ width: `${(r.n / max) * 100}%` }} /></div>
              <b>{r.n}</b>
            </li>
          ))}
        </ul>
        {sel.evidence.map((e) => (
          <blockquote key={e.id} className="evidence">
            “{trimQuote(e.text)}”
            <footer>{e.rating ? `${e.rating}★` : ""}{e.date ? ` · ${fmtDate(e.date)}` : ""} · review {e.id}</footer>
          </blockquote>
        ))}
      </div>
    </div>
  );
}
