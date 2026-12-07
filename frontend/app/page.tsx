"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { FeePanel, Sparkline, StarSplit, ThemeMap, WeeklyRating, WeeklyVolume } from "@/components/Charts";
import type { DecisionResult, PulseResult } from "@/lib/types";
import {
  DATASET_URL, MAX_REVIEWS, RATING_LABEL, SAMPLE_URL, avgRating, feeBreakdown, filterReviews, fmtDate, starSplit, toReviews, weekly,
  type ParsedReviews, type RatingFilter,
} from "@/lib/reviews";

type Step = "home" | "load" | "insights" | "pulse" | "approve";
type ApiError = { error: string; detail?: string };
type Source = "collected" | "sample" | "upload";
type Uploaded = ParsedReviews & { name: string };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({ error: `Unexpected response from the server (${res.status}). Please try again.` }));
  if (!res.ok) throw data as ApiError;
  return data as T;
}

const STEPS: { key: Step; label: string }[] = [
  { key: "load", label: "Load" },
  { key: "insights", label: "Insights" },
  { key: "pulse", label: "Pulse" },
  { key: "approve", label: "Approve" },
];

const SOURCE_NAME: Record<Source, string> = { collected: "Groww Play Store reviews", sample: "Sample CSV (200 reviews)", upload: "Your CSV" };

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>("home");

  const [collected, setCollected] = useState<ParsedReviews | null>(null);
  const [sample, setSample] = useState<ParsedReviews | null>(null);
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [dataError, setDataError] = useState("");
  const [source, setSource] = useState<Source>("collected");
  const [weeks, setWeeks] = useState(12);
  const [rating, setRating] = useState<RatingFilter>("all");
  const fileRef = useRef<HTMLInputElement>(null);

  const [result, setResult] = useState<PulseResult | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [runError, setRunError] = useState<ApiError | null>(null);
  const [analysed, setAnalysed] = useState<ReturnType<typeof filterReviews>>([]);
  const [analysedLabel, setAnalysedLabel] = useState("");
  const [decision, setDecision] = useState<DecisionResult | null>(null);

  useEffect(() => {
    api<{ authed: boolean }>("/api/session").then((r) => setAuthed(r.authed)).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (!authed) return;
    fetch(DATASET_URL, { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => setCollected(toReviews(t)))
      .catch(() => setDataError("We couldn't load the collected Groww reviews right now. You can still try the sample CSV or upload your own."));
  }, [authed]);

  async function loadSample() {
    setSource("sample");
    if (sample) return;
    try {
      const t = await fetch(SAMPLE_URL).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));
      setSample(toReviews(t));
    } catch {
      setDataError("The sample CSV couldn't be loaded. Please refresh the page.");
    }
  }

  const pool = source === "upload" ? uploaded : source === "sample" ? sample : collected;
  const selection = useMemo(() => (pool ? filterReviews(pool.reviews, weeks, rating) : []), [pool, weeks, rating]);

  const reached: Record<Step, boolean> = { home: true, load: true, insights: analysed.length > 0, pulse: !!result, approve: !!result };

  function label() {
    const src = source === "upload" ? `Your CSV (${uploaded?.name ?? "file"})` : SOURCE_NAME[source];
    const time = pool && !pool.hasDates ? "all dates" : `last ${weeks} weeks`;
    return `${src} · ${time} · ${RATING_LABEL[rating].toLowerCase()}`;
  }

  async function runAnalysis() {
    if (!selection.length) return;
    setRunError(null); setResult(null); setDecision(null);
    setAnalysed(selection); setAnalysedLabel(label());
    setStep("insights"); window.scrollTo({ top: 0 });
    setRunning(true); setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    try {
      const data = await api<PulseResult>("/api/run", {
        method: "POST",
        body: JSON.stringify({ source_label: label(), reviews: selection.map((r) => ({ id: r.id, date: r.date, rating: r.rating, text: r.text })) }),
      });
      setResult(data);
    } catch (e) {
      setRunError(e as ApiError);
    } finally {
      clearInterval(t); setRunning(false);
    }
  }

  async function onUpload(file: File) {
    setDataError("");
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") { setDataError("Please choose a .csv file."); return; }
    if (file.size > 15 * 1024 * 1024) { setDataError("That file is larger than 15 MB. Please upload a smaller export."); return; }
    try {
      const parsed = toReviews(await file.text());
      if (!parsed.reviews.length) throw new Error("We found the columns, but no reviews with at least 3 words.");
      setUploaded({ ...parsed, name: file.name });
      setSource("upload");
      setStep("load");
    } catch (e) {
      setDataError((e as Error).message);
    }
  }

  function go(s: Step) { if (reached[s]) { setStep(s); window.scrollTo({ top: 0 }); } }

  if (authed === null) return <main className="wrap" aria-busy="true" />;
  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <button className="logo" onClick={() => go("home")}>
            <span className="logo-mark" aria-hidden>◆</span> Weekly Product Pulse <span className="pill">Groww</span>
          </button>
          <nav className="stepper" aria-label="Steps">
            {STEPS.map((s, i) => {
              const idx = STEPS.findIndex((x) => x.key === step);
              const state = s.key === "approve" && decision ? "done" : s.key === step ? "on" : i < idx ? "done" : "";
              return (
                <button key={s.key} className={`stp ${state}`} disabled={!reached[s.key]} onClick={() => go(s.key)} aria-current={s.key === step ? "step" : undefined}
                  title={reached[s.key] ? "" : "Complete the previous step first"}>
                  <span className="n">{state === "done" ? "✓" : i + 1}</span>{s.label}
                </button>
              );
            })}
          </nav>
          <button className="link-btn" onClick={async () => { await api("/api/session", { method: "DELETE" }).catch(() => null); setAuthed(false); }}>Sign out</button>
        </div>
      </header>

      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} />

      <main className="wrap">
        {dataError && <div className="error" role="alert">{dataError} <button className="link-btn inline" onClick={() => setDataError("")}>Dismiss</button></div>}

        {step === "home" && (
          <HomeStep
            collected={collected}
            onCollected={() => { setSource("collected"); setStep("load"); }}
            onSample={async () => { await loadSample(); setStep("load"); }}
            onUpload={() => { setStep("load"); setSource("upload"); }}
          />
        )}

        {step === "load" && (
          <LoadStep
            collected={collected} sample={sample} uploaded={uploaded} source={source}
            pickCollected={() => setSource("collected")} pickSample={loadSample} pickUpload={() => setSource("upload")}
            weeks={weeks} setWeeks={setWeeks} rating={rating} setRating={setRating}
            pool={pool} count={selection.length} label={label()}
            onBrowse={() => fileRef.current?.click()} onDrop={onUpload} onRun={runAnalysis}
          />
        )}

        {step === "insights" && (
          <InsightsStep reviews={analysed} label={analysedLabel} result={result} running={running} elapsed={elapsed} error={runError}
            onRetry={runAnalysis} onBack={() => setStep("load")} onNext={() => go("pulse")} />
        )}

        {step === "pulse" && result && <PulseStep result={result} onBack={() => go("insights")} onNext={() => go("approve")} />}

        {step === "approve" && result && (
          <ApproveStep result={result} decision={decision} setDecision={setDecision}
            onNewRun={() => { setResult(null); setDecision(null); setAnalysed([]); setStep("load"); }} />
        )}
      </main>
    </>
  );
}

/* ================================================================== small UI bits */
function Info({ text }: { text: string }) {
  return (
    <span className="info" tabIndex={0} role="note" aria-label={text}>
      ⓘ<span className="info-tip" aria-hidden>{text}</span>
    </span>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn ghost sm" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); }}>
      {done ? "✓ Copied to clipboard" : label}
    </button>
  );
}

/* ================================================================== Login */
function Login({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try { await api("/api/session", { method: "POST", body: JSON.stringify({ passcode: code }) }); onDone(); }
    catch (e) { setErr((e as ApiError).error === "Wrong passcode" ? "That passcode isn't right. Ask your team lead for the current one." : (e as ApiError).error || "Could not sign in"); }
    finally { setBusy(false); }
  }
  return (
    <main className="wrap">
      <div className="card login">
        <div className="eyebrow">Weekly Product Pulse</div>
        <h2>Welcome back</h2>
        <p className="sub">Turn app reviews into a weekly product update and a ready-to-use support answer. Enter your team passcode to start.</p>
        <form onSubmit={submit}>
          <label htmlFor="code" className="field-label">Team passcode</label>
          <input id="code" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          {err && <div className="error" role="alert" style={{ margin: 0 }}>{err}</div>}
          <button className="btn primary" disabled={!code || busy}>{busy && <span className="spinner" />}Continue</button>
        </form>
      </div>
    </main>
  );
}

/* ================================================================== Home */
function HomeStep({ collected, onCollected, onSample, onUpload }: { collected: ParsedReviews | null; onCollected: () => void; onSample: () => void; onUpload: () => void }) {
  const all = useMemo(() => collected?.reviews ?? [], [collected]);
  const twelve = useMemo(() => filterReviews(all, 12, "all"), [all]);
  const avg = avgRating(twelve);
  const fees = useMemo(() => feeBreakdown(twelve), [twelve]);
  const split = useMemo(() => starSplit(twelve), [twelve]);
  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">For product &amp; support teams</div>
          <h1>Know what users are saying<br /><span className="grad">in two minutes, every week.</span></h1>
          <p className="lead">
            Pick a set of app reviews. You get the top themes with real quotes, a short update for the product team, and a clear
            explanation of the fee users find most confusing. <b>Nothing is saved or emailed until you approve it.</b>
          </p>

          <div className="starts">
            <button className="start primary" onClick={onCollected} disabled={!collected}>
              <span className="start-ico" aria-hidden>▶</span>
              <span><b>Analyse Groww reviews</b><small>{collected ? `${twelve.length.toLocaleString("en-IN")} Play Store reviews · last 12 weeks` : "Loading reviews…"}</small></span>
            </button>
            <button className="start" onClick={onSample}>
              <span className="start-ico" aria-hidden>◎</span>
              <span><b>Try a sample CSV</b><small>200 reviews · good for a quick demo</small></span>
            </button>
            <button className="start" onClick={onUpload}>
              <span className="start-ico" aria-hidden>⇪</span>
              <span><b>Upload your own CSV</b><small>Any export with a review text column</small></span>
            </button>
          </div>
        </div>
        <div className="hero-side">
          <div className="card mini">
            <div className="eyebrow">Average rating · 12 weeks <Info text="Mean star rating of all collected Groww reviews in the last 12 weeks." /></div>
            <div className="big">{avg ?? "–"}<span className="star">★</span></div>
            <div className="muted small">{split.happy}% happy (4–5★) · {split.unhappy}% unhappy (1–2★)</div>
          </div>
          <div className="card mini">
            <div className="eyebrow">Most-mentioned charge <Info text="Reviews that mention a fee or charge, grouped by type. The biggest group is shown." /></div>
            <div className="big warm-text">{fees[0]?.n ?? "–"}</div>
            <div className="muted small">reviews mention: {fees[0]?.label ?? "charges"}</div>
          </div>
        </div>
      </section>

      <h2 className="h small">How it works</h2>
      <ol className="how">
        {[
          ["Load", "Choose Groww reviews, the sample, or your own CSV. Filter by weeks and star rating."],
          ["Insights", "See up to 5 themes with real counts, 3 exact user quotes, and the most confusing fee."],
          ["Pulse", "Read a short update (max 250 words) and a fee explanation (max 6 bullets). Copy either one."],
          ["Approve", "Check everything, add your name, then approve. Only then is it saved to the Google Doc and drafted in Gmail."],
        ].map(([t, d], i) => (
          <li key={t} className="card"><span className="how-n">0{i + 1}</span><b>{t}</b><p className="muted">{d}</p></li>
        ))}
      </ol>

      <h2 className="h small" style={{ marginTop: 32 }}>Common questions</h2>
      <div className="faq">
        {[
          ["Will anything be sent automatically?", "No. Approving saves an entry to the team's Google Doc and creates a Gmail draft. You open the draft and send it yourself, if you want to."],
          ["Are the quotes real?", "Yes. Every quote is checked against the original review text. If the AI rewords one, it's replaced with the user's exact words."],
          ["Where do the fee facts come from?", "Only from Groww's official pricing page, checked on the date shown as \"Last checked\". The AI is not allowed to add any other numbers or claims."],
          ["What CSV can I upload?", "Any CSV with a column of review text (named review_text, content, review or text). Rating and date columns are optional but unlock the star and weekly charts. Download the sample CSV to see the format."],
          ["How long does it take?", "Usually under a minute, sometimes up to two for large files. You can look at the charts while the AI is writing."],
        ].map(([q, a]) => (
          <details key={q} className="card faq-item"><summary>{q}</summary><p className="muted">{a}</p></details>
        ))}
      </div>
    </>
  );
}

/* ================================================================== Load */
function LoadStep(p: {
  collected: ParsedReviews | null; sample: ParsedReviews | null; uploaded: Uploaded | null; source: Source;
  pickCollected: () => void; pickSample: () => void; pickUpload: () => void;
  weeks: number; setWeeks: (n: number) => void; rating: RatingFilter; setRating: (r: RatingFilter) => void;
  pool: ParsedReviews | null; count: number; label: string;
  onBrowse: () => void; onDrop: (f: File) => void; onRun: () => void;
}) {
  const c = p.collected?.reviews ?? [];
  const span = (rs: { date: string }[]) => {
    const d = rs.map((r) => r.date).filter(Boolean).sort();
    return d.length ? `${fmtDate(d[0])} – ${fmtDate(d.at(-1))}` : "no dates";
  };
  const noDates = !!p.pool && !p.pool.hasDates;
  const noRatings = !!p.pool && !p.pool.hasRatings;
  const tooFew = p.count > 0 && p.count < 30;

  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 1 of 4 · Load</div>
          <h2 className="h">Which reviews should we look at?</h2>
          <p className="muted">Pick a source, then narrow it down by time and star rating.</p>
        </div>
      </div>

      <div className="srcs">
        <button className={`choice ${p.source === "collected" ? "on" : ""}`} onClick={p.pickCollected} disabled={!p.collected} aria-pressed={p.source === "collected"}>
          <span className="choice-top"><b>Groww Play Store reviews</b>{p.source === "collected" && <span className="check" aria-hidden>✓</span>}</span>
          <span className="muted">{p.collected ? `${c.length.toLocaleString("en-IN")} reviews · ${span(c)}` : "Loading…"}</span>
          <span className="muted small">Collected weekly from Google Play. Recommended.</span>
        </button>
        <button className={`choice ${p.source === "sample" ? "on" : ""}`} onClick={p.pickSample} aria-pressed={p.source === "sample"}>
          <span className="choice-top"><b>Sample CSV</b>{p.source === "sample" && <span className="check" aria-hidden>✓</span>}</span>
          <span className="muted">{p.sample ? `${p.sample.reviews.length} reviews · ${span(p.sample.reviews)}` : "200 reviews · quick demo"}</span>
          <a className="small" href={SAMPLE_URL} download="sample-reviews.csv" onClick={(e) => e.stopPropagation()}>Download sample CSV</a>
        </button>
        <button className={`choice ${p.source === "upload" ? "on" : ""}`} onClick={p.pickUpload} aria-pressed={p.source === "upload"}>
          <span className="choice-top"><b>Your own CSV</b>{p.source === "upload" && <span className="check" aria-hidden>✓</span>}</span>
          <span className="muted">{p.uploaded ? `${p.uploaded.name} · ${p.uploaded.reviews.length.toLocaleString("en-IN")} reviews` : "Upload an export from any app store or survey tool"}</span>
          <span className="muted small">Needs a review text column.</span>
        </button>
      </div>

      {p.source === "upload" && <UploadZone uploaded={p.uploaded} onBrowse={p.onBrowse} onDrop={p.onDrop} />}

      {(p.source !== "upload" || p.uploaded) && (
        <>
          <div className="grid two" style={{ marginTop: 16 }}>
            <fieldset className="card" disabled={noDates}>
              <legend className="eyebrow">Time range</legend>
              {noDates && <p className="muted small" style={{ marginTop: 0 }}>This file has no date column, so all reviews are included.</p>}
              <div className="seg">
                {[[4, "Last month"], [8, "Last 2 months"], [12, "Last 3 months"]].map(([w, d]) => (
                  <button key={w} className={p.weeks === w ? "on" : ""} onClick={() => p.setWeeks(w as number)} aria-pressed={p.weeks === w}>
                    <b>{w} weeks</b><span>{d}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="card" disabled={noRatings}>
              <legend className="eyebrow">Star rating</legend>
              {noRatings && <p className="muted small" style={{ marginTop: 0 }}>This file has no rating column, so all reviews are included.</p>}
              <div className="seg">
                {(Object.keys(RATING_LABEL) as RatingFilter[]).map((r) => (
                  <button key={r} className={p.rating === r ? "on" : ""} onClick={() => p.setRating(r)} aria-pressed={p.rating === r}>
                    <b>{RATING_LABEL[r]}</b><span>{r === "all" ? "Full picture" : r === "low" ? "Complaints only" : r === "mid" ? "Mixed" : "Praise only"}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="summary card">
            <div>
              <b className="summary-n">{p.count.toLocaleString("en-IN")} reviews selected</b>
              <div className="muted small">{p.label}{p.count >= MAX_REVIEWS ? ` · limited to the ${MAX_REVIEWS.toLocaleString("en-IN")} most recent` : ""}</div>
              {tooFew && <div className="warn small">Fewer than 30 reviews can give thin results. Try a longer time range or all ratings.</div>}
              {p.count === 0 && <div className="warn small">No reviews match these filters. Try a longer time range or all ratings.</div>}
            </div>
            <div className="summary-cta">
              <button className="btn primary lg" onClick={p.onRun} disabled={!p.count}>Analyse {p.count ? p.count.toLocaleString("en-IN") : ""} reviews →</button>
              <span className="muted small">Takes about a minute. Nothing is saved yet.</span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function UploadZone({ uploaded, onBrowse, onDrop }: { uploaded: Uploaded | null; onBrowse: () => void; onDrop: (f: File) => void }) {
  const [over, setOver] = useState(false);
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onDrop(f); }}
      >
        <span className="drop-ico" aria-hidden>⇪</span>
        <b>{uploaded ? "Drop a different CSV to replace it" : "Drag and drop your CSV here"}</b>
        <span className="muted small">or</span>
        <button className="btn ghost" onClick={onBrowse}>Choose a file</button>
        <span className="muted small">
          Needs a review text column (<code>review_text</code>, <code>content</code>, <code>review</code> or <code>text</code>). <code>rating</code> and <code>date</code> are optional. Not sure?{" "}
          <a href={SAMPLE_URL} download="sample-reviews.csv">Download the sample CSV</a> to see the format.
        </span>
      </div>

      {uploaded && (
        <div className="preview">
          <div className="chips">
            <span className="chip ok">✓ {uploaded.reviews.length.toLocaleString("en-IN")} reviews read</span>
            <span className="chip">Text: <b>{uploaded.detected.text}</b></span>
            <span className={`chip ${uploaded.detected.rating ? "" : "over"}`}>Rating: <b>{uploaded.detected.rating ?? "not found"}</b></span>
            <span className={`chip ${uploaded.detected.date ? "" : "over"}`}>Date: <b>{uploaded.detected.date ?? "not found"}</b></span>
            {uploaded.skipped > 0 && <span className="chip">{uploaded.skipped} very short {uploaded.skipped === 1 ? "row" : "rows"} skipped</span>}
          </div>
          <table className="ptable">
            <caption className="muted small">First 3 rows, as we read them</caption>
            <thead><tr><th>Date</th><th>Rating</th><th>Review</th></tr></thead>
            <tbody>
              {uploaded.reviews.slice(0, 3).map((r) => (
                <tr key={r.id}><td>{r.date || "–"}</td><td>{r.rating ? `${r.rating}★` : "–"}</td><td>{r.text.length > 140 ? r.text.slice(0, 140) + "…" : r.text}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ================================================================== Insights */
function InsightsStep(p: {
  reviews: ReturnType<typeof filterReviews>; label: string; result: PulseResult | null; running: boolean; elapsed: number;
  error: ApiError | null; onRetry: () => void; onBack: () => void; onNext: () => void;
}) {
  const r = p.result;
  const avg = avgRating(p.reviews);
  const split = useMemo(() => starSplit(p.reviews), [p.reviews]);
  const weeks = useMemo(() => weekly(p.reviews), [p.reviews]);
  const fees = useMemo(() => feeBreakdown(p.reviews), [p.reviews]);
  const feeKey = r?.fee_issue.category && fees.some((f) => f.key === r.fee_issue.category) ? r.fee_issue.category : fees[0]?.key ?? "";
  const fee = fees.find((f) => f.key === feeKey);
  const dates = p.reviews.map((x) => x.date).filter(Boolean).sort();
  const hasRatings = p.reviews.some((x) => x.rating != null);

  const summary = useMemo(() => {
    if (!r) return null;
    const ranked = [...r.themes].sort((a, b) => (b.review_count ?? 0) - (a.review_count ?? 0));
    const top = r.themes.find((t) => t.name === r.top_3_themes[0]) ?? ranked[0];
    const worst = [...r.themes].filter((t) => t.avg_rating != null && (t.review_count ?? 0) >= 5).sort((a, b) => (a.avg_rating as number) - (b.avg_rating as number))[0];
    return { top, worst };
  }, [r]);

  const nextBtn = (
    <button className="btn primary lg" onClick={p.onNext} disabled={!r}>
      {r ? "Read the pulse →" : p.running ? <><span className="spinner" />Writing… {p.elapsed}s</> : "Read the pulse →"}
    </button>
  );

  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 2 of 4 · Insights</div>
          <h2 className="h">What users are saying</h2>
          <p className="muted">{p.label}{dates.length ? ` · ${fmtDate(dates[0])} to ${fmtDate(dates.at(-1))}` : ""}</p>
        </div>
        {nextBtn}
      </div>

      {p.error && (
        <div className="error" role="alert">
          <b>The analysis didn&apos;t finish.</b> {p.error.error}{" "}
          <button className="btn ghost sm" style={{ marginTop: 0 }} onClick={p.onRetry}>Try again</button>
          {p.error.detail && <small>Technical detail: {p.error.detail}</small>}
        </div>
      )}

      <div className="tldr card" aria-live="polite">
        <span className="tldr-k">In short</span>
        {r && summary ? (
          <p>
            {hasRatings && <>Average rating is <b>{avg}★</b>, with {split.unhappy}% of reviews at 1–2★. </>}
            The biggest theme is <b>{summary.top?.name}</b> ({summary.top?.review_count} reviews)
            {summary.worst && summary.worst.name !== summary.top?.name ? <>, and the unhappiest is <b>{summary.worst.name}</b> ({summary.worst.avg_rating}★)</> : null}.
            {fee && fee.n > 0 && <> The most-mentioned charge type is <b>{fee.label}</b>, mentioned in {fee.n} reviews.</>}
          </p>
        ) : (
          <p className="muted">{p.running ? <><span className="spinner" /> The AI is reading {p.reviews.length.toLocaleString("en-IN")} reviews ({p.elapsed}s). The charts below are ready to explore now.</> : "Run the analysis to see the summary."}</p>
        )}
      </div>

      <div className="tiles">
        <div className="card tile">
          <div className="tile-top"><b>{p.reviews.length.toLocaleString("en-IN")}</b><Sparkline values={weeks.map((w) => w.n)} /></div>
          <span>reviews analysed <Info text="The reviews you selected on the Load step. The small line shows reviews per week." /></span>
        </div>
        <div className="card tile"><b>{avg ?? "–"}<span className="star">★</span></b><span>average rating</span></div>
        <div className="card tile">
          <b>{r?.theme_coverage ? `${r.theme_coverage.matched_pct}%` : "…"}</b>
          <span>fit a theme <Info text="Share of reviews that match at least one theme's keywords. Short reviews like 'good app' usually don't fit any theme." /></span>
        </div>
        <div className="card tile"><b className="warm-text">{fee?.n ?? 0}</b><span>reviews mention: {fee?.label ?? "charges"}</span></div>
      </div>

      <div className="grid two">
        <section className="card">
          <h3>Themes <Info text="The AI groups reviews into up to 5 themes and names keywords for each. We then count how many reviews actually match, so these numbers are real counts, not estimates." /></h3>
          <p className="sub">Real review counts · share · average rating · top 3 ranked</p>
          {r ? (
            <>
              <ThemeMap themes={r.themes} top3={r.top_3_themes} />
              {r.theme_coverage && <p className="note">{(r.theme_coverage.total - r.theme_coverage.matched).toLocaleString("en-IN")} short or general reviews didn&apos;t fit a theme. Hover a theme to see its keywords.</p>}
            </>
          ) : <Pending running={p.running} elapsed={p.elapsed} what="Grouping reviews into themes" />}
        </section>
        <section className="card">
          <h3>Star ratings</h3>
          <p className="sub">{hasRatings ? `How ${split.rated.toLocaleString("en-IN")} reviews rate the app` : "No rating column in this data"}</p>
          {hasRatings && (
            <>
              <StarSplit counts={split.counts} total={split.rated} />
              <div className="chips" style={{ marginTop: 14 }}>
                <span className="chip ok">{split.happy}% happy (4–5★)</span>
                <span className="chip over">{split.unhappy}% unhappy (1–2★)</span>
              </div>
            </>
          )}
        </section>
      </div>

      {weeks.length > 1 && (
        <section className="card" style={{ marginTop: 16 }}>
          <h3>Week by week</h3>
          <p className="sub">Is the volume or the mood changing? Hover a week for its number.</p>
          <div className="grid two">
            <figure className="fig"><figcaption>Reviews per week</figcaption><WeeklyVolume weeks={weeks} /></figure>
            {hasRatings && <figure className="fig"><figcaption>Average rating per week</figcaption><WeeklyRating weeks={weeks} /></figure>}
          </div>
        </section>
      )}

      <div className="section-title">
        <div className="eyebrow">Voice of the user</div>
        <h2 className="h small">3 real quotes, word for word <Info text="Each quote is checked against the original review. If the AI changed any words, the exact sentence from that review is used instead." /></h2>
      </div>
      {r ? (
        <div className="quotes3">
          {r.quotes.map((q) => (
            <figure key={q.review_id + q.quote.slice(0, 8)} className="card qcard">
              <span className="qmark" aria-hidden>“</span>
              <blockquote>{q.quote}</blockquote>
              <figcaption>
                <span className="tag">{q.theme}</span>
                <span className="muted small">{q.rating ? `${q.rating}★` : ""}{q.date ? ` · ${fmtDate(q.date)}` : ""}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : <div className="card"><Pending running={p.running} elapsed={p.elapsed} what="Choosing and checking quotes" /></div>}

      <section className="card" style={{ marginTop: 16 }}>
        <div className="row between">
          <div>
            <h3>The charge users find most confusing</h3>
            <p className="sub">Reviews that mention each type of charge, and how many sound confused or upset</p>
          </div>
          {r && <span className="tag warm-tag">Explained on the next step</span>}
        </div>
        <FeePanel rows={fees} selectedKey={feeKey} />
        {r && (
          <div className="callout">
            <span className="k">What users misunderstand</span>
            <b>{r.fee_issue.name}.</b> {r.fee_issue.user_confusion}
          </div>
        )}
      </section>

      <div className="foot-actions">
        <button className="btn ghost" onClick={p.onBack}>← Change reviews</button>
        {nextBtn}
      </div>
    </section>
  );
}

function Pending({ running, elapsed, what }: { running: boolean; elapsed: number; what: string }) {
  return (
    <div className="pending" aria-live="polite">
      {running
        ? <div><span className="spinner" /> {what}… {elapsed}s <span className="muted small">(usually under a minute)</span></div>
        : <span className="muted">Not available yet. Use &quot;Try again&quot; above.</span>}
      <div className="skel" /><div className="skel" /><div className="skel short" />
    </div>
  );
}

/* ================================================================== Pulse */
function explainerText(r: PulseResult) {
  const e = r.explainer;
  return `${e.title}\n${e.bullets.map((b) => `• ${b}`).join("\n")}\n\nSources:\n${e.source_links.map((l) => `- ${l}`).join("\n")}\n\nLast checked: ${e.last_checked}`;
}

function PulseStep({ result: r, onBack, onNext }: { result: PulseResult; onBack: () => void; onNext: () => void }) {
  const over = r.pulse_word_count > 250;
  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 3 of 4 · Pulse</div>
          <h2 className="h">Your two drafts are ready</h2>
          <p className="muted">Read them through. You can copy either one now, or save both on the next step.</p>
        </div>
        <button className="btn primary lg" onClick={onNext}>Looks good, review &amp; approve →</button>
      </div>

      <div className="grid two">
        <section className="card">
          <div className="row between">
            <div><span className="for">For the product team</span><h3>Weekly product pulse</h3><p className="sub">Top themes, quotes, one key observation, 3 actions</p></div>
            <div className={`counter ${over ? "bad" : ""}`}><b>{r.pulse_word_count}</b><span>of 250 words</span></div>
          </div>
          <div className="meter" aria-hidden><div style={{ width: `${Math.min(100, (r.pulse_word_count / 250) * 100)}%` }} /></div>
          <Markdown text={r.pulse} />
          <CopyButton text={r.pulse.replace(/\*\*/g, "")} label="Copy pulse" />
        </section>

        <section className="card explainer">
          <span className="for warm">For customers, via support</span>
          <h3>Fee explanation</h3>
          <p className="sub">Plain facts only, from official Groww sources</p>
          <div className="chips">
            <span className="chip">{r.explainer.bullets.length} of max 6 bullets</span>
            <span className="chip">{r.explainer.source_links.length} official links</span>
            <span className="chip">Last checked {r.explainer.last_checked}</span>
          </div>
          <p className="ex-title">{r.explainer.title}</p>
          <ul>{r.explainer.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
          <div className="sources">
            <span className="muted small">Sources</span>
            {r.explainer.source_links.map((l) => <a key={l} href={l} target="_blank" rel="noreferrer">{l}</a>)}
          </div>
          <div className="last">Last checked: {r.explainer.last_checked}</div>
          <CopyButton text={explainerText(r)} label="Copy for a support reply" />
        </section>
      </div>

      <div className="foot-actions">
        <button className="btn ghost" onClick={onBack}>← Back to insights</button>
        <button className="btn primary lg" onClick={onNext}>Looks good, review &amp; approve →</button>
      </div>
    </section>
  );
}

/* ================================================================== Approve */
const NAME_KEY = "pulse-approver-name";

function ApproveStep({ result: r, decision, setDecision, onNewRun }: {
  result: PulseResult; decision: DecisionResult | null; setDecision: (d: DecisionResult) => void; onNewRun: () => void;
}) {
  const [name, setName] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "reject">(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);

  useEffect(() => { setName(localStorage.getItem(NAME_KEY) || ""); }, []);

  async function decide(approved: boolean) {
    if (!name.trim()) { setErr({ error: "Please add your name first. It's saved with the decision so the team knows who approved it." }); return; }
    setErr(null); setBusy(approved ? "approve" : "reject");
    localStorage.setItem(NAME_KEY, name.trim());
    try {
      const d = await api<DecisionResult>("/api/decision", {
        method: "POST",
        body: JSON.stringify({ resume_url: r.resume_url, approved, approver_name: name.trim(), draft_to: draftTo.trim() }),
      });
      setDecision({ ...d, status: approved ? "saved" : "rejected", approver_name: d.approver_name ?? name.trim() });
    } catch (e) { setErr(e as ApiError); }
    finally { setBusy(null); setConfirmReject(false); }
  }

  const done = decision?.status === "saved";
  const rejected = decision?.status === "rejected";
  const st = (i: number) => (done ? "done" : busy === "approve" ? (i === 0 ? "run" : "wait") : rejected ? "skip" : "wait");
  const ico = (i: number) => (st(i) === "done" ? "✓" : st(i) === "run" ? <span className="spinner" /> : st(i) === "skip" ? "–" : String(i + 1));

  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 4 of 4 · Approve</div>
          <h2 className="h">{done ? "Saved and drafted" : rejected ? "Nothing was saved" : "Ready to save? You decide."}</h2>
          <p className="muted">Approving does two things below. The email is only drafted. You send it yourself, if you want to.</p>
        </div>
      </div>

      <div className="grid two">
        <section className="card">
          <h3>What happens when you approve</h3>
          <ol className="actions">
            <li className={st(0)}>
              <span className="a-ico" aria-hidden>{ico(0)}</span>
              <div>
                <b>Save to the team&apos;s Google Doc log</b>
                <p className="muted small">Adds today&apos;s date, top themes, the pulse, the fee issue, the explanation and its sources, and your name.</p>
                <code className="tech">notes.append_entry</code>
              </div>
            </li>
            <li className={st(1)}>
              <span className="a-ico" aria-hidden>{ico(1)}</span>
              <div>
                <b>Create a Gmail draft</b>
                <p className="muted small">&ldquo;{r.email_subject}&rdquo;, with the pulse and the support snippet. It waits in Drafts and is never sent automatically.</p>
                <code className="tech">gmail.create_draft</code>
              </div>
            </li>
          </ol>
          <details className="details">
            <summary>See exactly what will be saved</summary>
            <pre>{JSON.stringify(r.record, null, 2)}</pre>
          </details>
        </section>

        <section className="card">
          {!decision ? (
            <>
              <h3>Your decision</h3>
              <label className="field">
                <span>Your name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya, Product" maxLength={80} autoComplete="name" />
                <small className="muted">Saved with the entry so the team knows who approved it.</small>
              </label>
              <label className="field">
                <span>Send the draft to <em>(optional)</em></span>
                <input type="email" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} placeholder="team@company.com" autoComplete="email" />
                <small className="muted">Pre-fills the &ldquo;To&rdquo; field of the draft. Leave empty to fill it in later.</small>
              </label>
              <div className="status-line" aria-live="polite">
                {busy === "approve" ? "Saving to the Doc and creating the draft…" : busy === "reject" ? "Recording your decision…" : "Waiting for your decision · nothing has been saved yet"}
              </div>
              {err && <div className="error" role="alert">{err.error}{err.detail && <small>Technical detail: {err.detail}</small>}</div>}
              {confirmReject ? (
                <div className="confirm">
                  <span>Reject this run? Nothing will be saved, and you can start a new run any time.</span>
                  <div className="row">
                    <button className="btn ghost" onClick={() => setConfirmReject(false)} disabled={!!busy}>Keep reviewing</button>
                    <button className="btn danger" onClick={() => decide(false)} disabled={!!busy}>{busy === "reject" && <span className="spinner" />}Yes, reject</button>
                  </div>
                </div>
              ) : (
                <div className="row">
                  <button className="btn danger" onClick={() => setConfirmReject(true)} disabled={!!busy}>Reject</button>
                  <button className="btn primary lg" onClick={() => decide(true)} disabled={!!busy}>{busy === "approve" && <span className="spinner" />}Approve &amp; save</button>
                </div>
              )}
            </>
          ) : (
            <div className="result">
              <div className={`icon ${done ? "ok" : "no"}`} aria-hidden>{done ? "✓" : "–"}</div>
              <h3>{done ? "All done: 2 of 2 actions completed" : "Rejected: nothing was saved"}</h3>
              <p className="muted">
                {done
                  ? `Approved by ${decision.approver_name}. The entry is in the Google Doc, and your draft is waiting in Gmail${decision.draft_to ? ` (to ${decision.draft_to})` : ""}. Nothing has been sent.`
                  : `Rejected by ${decision.approver_name}. The Google Doc and Gmail were not touched.`}
              </p>
              <div className="row">
                {done && decision.doc_url && <a className="btn primary" href={decision.doc_url} target="_blank" rel="noreferrer">Open the Google Doc</a>}
                {done && <a className="btn ghost" href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noreferrer">Open Gmail drafts</a>}
                <button className="btn ghost" onClick={onNewRun}>Start a new run</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
