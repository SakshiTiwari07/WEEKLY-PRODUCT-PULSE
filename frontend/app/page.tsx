"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { FeePanel, Sparkline, StarSplit, ThemeMap, WeeklyRating, WeeklyVolume } from "@/components/Charts";
import type { DecisionResult, PulseResult } from "@/lib/types";
import {
  DATASET_URL, MAX_REVIEWS, RATING_LABEL, avgRating, feeBreakdown, filterReviews, fmtDate, starSplit, toReviews, weekly,
  type ParsedReviews, type RatingFilter,
} from "@/lib/reviews";

type Step = "home" | "load" | "insights" | "pulse" | "approve";
type ApiError = { error: string; detail?: string };
type Source = "collected" | "upload";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({ error: `Unexpected response (${res.status})` }));
  if (!res.ok) throw data as ApiError;
  return data as T;
}

const STEPS: { key: Step; label: string }[] = [
  { key: "load", label: "Load" },
  { key: "insights", label: "Insights" },
  { key: "pulse", label: "Pulse" },
  { key: "approve", label: "Approve" },
];

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>("home");

  // data
  const [collected, setCollected] = useState<ParsedReviews | null>(null);
  const [uploaded, setUploaded] = useState<(ParsedReviews & { name: string }) | null>(null);
  const [dataError, setDataError] = useState<string>("");
  const [source, setSource] = useState<Source>("collected");
  const [weeks, setWeeks] = useState(12);
  const [rating, setRating] = useState<RatingFilter>("all");
  const fileRef = useRef<HTMLInputElement>(null);

  // run
  const [result, setResult] = useState<PulseResult | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [runError, setRunError] = useState<ApiError | null>(null);
  const [analysed, setAnalysed] = useState<ReturnType<typeof filterReviews>>([]);

  // approve
  const [decision, setDecision] = useState<DecisionResult | null>(null);

  useEffect(() => {
    api<{ authed: boolean }>("/api/session").then((r) => setAuthed(r.authed)).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (!authed) return;
    fetch(DATASET_URL, { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => setCollected(toReviews(t)))
      .catch((e) => setDataError(`Could not load the collected reviews (${e.message}). You can still upload a CSV.`));
  }, [authed]);

  const pool = source === "upload" ? uploaded : collected;
  const selection = useMemo(() => (pool ? filterReviews(pool.reviews, weeks, rating) : []), [pool, weeks, rating]);

  const reached: Record<Step, boolean> = {
    home: true, load: true,
    insights: analysed.length > 0,
    pulse: !!result,
    approve: !!result,
  };

  function sourceLabel() {
    const src = source === "upload" ? `Upload: ${uploaded?.name ?? "CSV"}` : "Google Play (collected)";
    return `${src} · ${weeks} weeks · ${RATING_LABEL[rating]}`;
  }

  async function runAnalysis() {
    if (!selection.length) return;
    setRunError(null);
    setResult(null);
    setDecision(null);
    setAnalysed(selection);
    setStep("insights");
    setRunning(true);
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    try {
      const data = await api<PulseResult>("/api/run", {
        method: "POST",
        body: JSON.stringify({
          source_label: sourceLabel(),
          reviews: selection.map((r) => ({ id: r.id, date: r.date, rating: r.rating, text: r.text })),
        }),
      });
      setResult(data);
    } catch (e) {
      setRunError(e as ApiError);
    } finally {
      clearInterval(t);
      setRunning(false);
    }
  }

  async function onUpload(file: File) {
    setDataError("");
    try {
      const parsed = toReviews(await file.text());
      if (!parsed.reviews.length) throw new Error("No reviews with text found in this file.");
      setUploaded({ ...parsed, name: file.name });
      setSource("upload");
      setStep("load");
    } catch (e) {
      setDataError((e as Error).message);
    }
  }

  function go(s: Step) {
    if (reached[s]) { setStep(s); window.scrollTo({ top: 0 }); }
  }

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
                <button key={s.key} className={`stp ${state}`} disabled={!reached[s.key]} onClick={() => go(s.key)} aria-current={s.key === step ? "step" : undefined}>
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
        {dataError && <div className="error" role="alert">{dataError}</div>}

        {step === "home" && (
          <HomeStep collected={collected} onStart={() => { setSource("collected"); setStep("load"); }} onUpload={() => fileRef.current?.click()} />
        )}

        {step === "load" && (
          <LoadStep
            collected={collected} uploaded={uploaded} source={source} setSource={setSource}
            weeks={weeks} setWeeks={setWeeks} rating={rating} setRating={setRating}
            count={selection.length} label={sourceLabel()} onUpload={() => fileRef.current?.click()} onRun={runAnalysis}
          />
        )}

        {step === "insights" && (
          <InsightsStep
            reviews={analysed} label={sourceLabel()} result={result} running={running} elapsed={elapsed} error={runError}
            onRetry={runAnalysis} onBack={() => setStep("load")} onNext={() => go("pulse")}
          />
        )}

        {step === "pulse" && result && <PulseStep result={result} onBack={() => go("insights")} onNext={() => go("approve")} />}

        {step === "approve" && result && (
          <ApproveStep result={result} decision={decision} setDecision={setDecision} onNewRun={() => { setResult(null); setDecision(null); setAnalysed([]); setStep("load"); }} />
        )}
      </main>
    </>
  );
}

/* ================================================================== Login */
function Login({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("/api/session", { method: "POST", body: JSON.stringify({ passcode: code }) }); onDone(); }
    catch (e) { setErr((e as ApiError).error || "Could not sign in"); }
    finally { setBusy(false); }
  }
  return (
    <main className="wrap">
      <div className="card login">
        <div className="eyebrow">Weekly Product Pulse</div>
        <h2>Sign in</h2>
        <p className="sub">Enter the team passcode to continue.</p>
        <form onSubmit={submit}>
          <label htmlFor="code" className="sr-only">Passcode</label>
          <input id="code" type="password" autoComplete="current-password" placeholder="Passcode" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          {err && <div className="error" role="alert" style={{ margin: 0 }}>{err}</div>}
          <button className="btn primary" disabled={!code || busy}>{busy && <span className="spinner" />}Sign in</button>
        </form>
      </div>
    </main>
  );
}

/* ================================================================== Home */
function HomeStep({ collected, onStart, onUpload }: { collected: ParsedReviews | null; onStart: () => void; onUpload: () => void }) {
  const all = collected?.reviews ?? [];
  const twelve = useMemo(() => filterReviews(all, 12, "all"), [all]);
  const avg = avgRating(twelve);
  const fees = useMemo(() => feeBreakdown(twelve), [twelve]);
  const split = useMemo(() => starSplit(twelve), [twelve]);
  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">Review intelligence · Groww</div>
          <h1>From thousands of reviews<br /><span className="grad">to one weekly pulse.</span></h1>
          <p className="lead">
            Analyse recent Play Store reviews, find the top themes, quote real users, and explain the fee people misunderstand most.
            Nothing is saved or drafted until you approve it.
          </p>
          <div className="row">
            <button className="btn primary lg" onClick={onStart} disabled={!collected}>
              {collected ? `Analyse ${twelve.length.toLocaleString("en-IN")} reviews →` : <><span className="spinner" />Loading reviews…</>}
            </button>
            <button className="btn ghost lg" onClick={onUpload}>⇪ Upload a CSV</button>
          </div>
          <ul className="kpis">
            <li><b>{twelve.length ? twelve.length.toLocaleString("en-IN") : "–"}</b><span>reviews · last 12 weeks</span></li>
            <li><b>≤5</b><span>themes clustered</span></li>
            <li><b>250</b><span>word limit on the pulse</span></li>
            <li><b>0</b><span>emails auto-sent</span></li>
          </ul>
        </div>
        <div className="hero-side" aria-hidden={!collected}>
          <div className="card mini">
            <div className="eyebrow">Average rating</div>
            <div className="big">{avg ?? "–"}<span className="star">★</span></div>
            <div className="muted small">{split.happy}% happy (4–5★) · {split.unhappy}% unhappy (1–2★)</div>
          </div>
          <div className="card mini">
            <div className="eyebrow">Most-mentioned charge</div>
            <div className="big warm-text">{fees[0]?.n ?? "–"}</div>
            <div className="muted small">reviews mention: {fees[0]?.label ?? "charges"}</div>
          </div>
        </div>
      </section>

      <ol className="how">
        {[
          ["Load", "Collected reviews or your own CSV. Pick 4, 8 or 12 weeks and the ratings to include."],
          ["Insights", "Up to 5 themes with real counts, 3 exact quotes, and the most confusing fee."],
          ["Pulse", "A ≤250-word note for the product team and a ≤6-bullet fee explainer for support."],
          ["Approve", "Only after you approve: append to the Google Doc log and create a Gmail draft."],
        ].map(([t, d], i) => (
          <li key={t} className="card">
            <span className="how-n">0{i + 1}</span>
            <b>{t}</b>
            <p className="muted">{d}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

/* ================================================================== Load */
function LoadStep(p: {
  collected: ParsedReviews | null; uploaded: (ParsedReviews & { name: string }) | null;
  source: Source; setSource: (s: Source) => void; weeks: number; setWeeks: (n: number) => void;
  rating: RatingFilter; setRating: (r: RatingFilter) => void; count: number; label: string;
  onUpload: () => void; onRun: () => void;
}) {
  const c = p.collected?.reviews ?? [];
  const range = c.length ? `${fmtDate(c.reduce((m, r) => (r.date && r.date < m ? r.date : m), "9999"))} – ${fmtDate(c.reduce((m, r) => (r.date > m ? r.date : m), ""))}` : "";
  const noDates = p.source === "upload" && p.uploaded && !p.uploaded.hasDates;
  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 01 · Load</div>
          <h2 className="h">Choose your reviews</h2>
          <p className="muted">Pick a source, a time range and the ratings to include.</p>
        </div>
      </div>

      <div className="grid two">
        <button className={`choice ${p.source === "collected" ? "on" : ""}`} onClick={() => p.setSource("collected")} disabled={!p.collected}>
          <b>Collected reviews</b>
          <span className="muted">{p.collected ? `${c.length.toLocaleString("en-IN")} Groww reviews from Google Play · ${range}` : "Loading…"}</span>
        </button>
        <button className={`choice ${p.source === "upload" ? "on" : ""}`} onClick={p.uploaded ? () => p.setSource("upload") : p.onUpload}>
          <b>Upload a CSV</b>
          <span className="muted">
            {p.uploaded ? `${p.uploaded.name} · ${p.uploaded.reviews.length.toLocaleString("en-IN")} reviews` : "Your own export with a review text column (rating and date optional)"}
          </span>
          {p.uploaded && <span className="link-btn inline" onClick={(e) => { e.stopPropagation(); p.onUpload(); }}>Replace file</span>}
        </button>
      </div>

      <div className="grid two" style={{ marginTop: 16 }}>
        <fieldset className="card" disabled={!!noDates}>
          <legend className="eyebrow">Time range{noDates ? " (no date column in this file)" : ""}</legend>
          <div className="seg">
            {[[4, "Last month"], [8, "Two months"], [12, "Full window"]].map(([w, d]) => (
              <button key={w} className={p.weeks === w ? "on" : ""} onClick={() => p.setWeeks(w as number)}>
                <b>{w} weeks</b><span>{d}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="card">
          <legend className="eyebrow">Ratings</legend>
          <div className="seg">
            {(Object.keys(RATING_LABEL) as RatingFilter[]).map((r) => (
              <button key={r} className={p.rating === r ? "on" : ""} onClick={() => p.setRating(r)}><b>{RATING_LABEL[r]}</b></button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="summary card">
        <div>
          <div className="chips"><span className="chip">{p.label}</span></div>
          <div className="muted small">
            {p.count.toLocaleString("en-IN")} reviews will be analysed{p.count >= MAX_REVIEWS ? ` (most recent ${MAX_REVIEWS.toLocaleString("en-IN")})` : ""}.
            Theme clustering and writing take about 1–2 minutes.
          </div>
        </div>
        <button className="btn primary lg" onClick={p.onRun} disabled={!p.count}>Run analysis →</button>
      </div>
    </section>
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
  const dates = p.reviews.map((x) => x.date).filter(Boolean).sort();

  const nextBtn = (
    <button className="btn primary lg" onClick={p.onNext} disabled={!r}>
      {r ? "See the pulse →" : p.running ? <><span className="spinner" />Writing… {p.elapsed}s</> : "See the pulse →"}
    </button>
  );

  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 02 · Insights</div>
          <h2 className="h">What users are really saying</h2>
          <p className="muted">{p.label}{dates.length ? ` · ${fmtDate(dates[0])} to ${fmtDate(dates.at(-1))}` : ""}</p>
        </div>
        {nextBtn}
      </div>

      {p.error && (
        <div className="error" role="alert">
          {p.error.error} <button className="link-btn inline" onClick={p.onRetry}>Try again</button>
          {p.error.detail && <small>{p.error.detail}</small>}
        </div>
      )}

      <div className="tiles">
        <div className="card tile">
          <div className="tile-top"><b>{p.reviews.length.toLocaleString("en-IN")}</b><Sparkline values={weeks.map((w) => w.n)} /></div>
          <span>reviews analysed</span>
        </div>
        <div className="card tile"><b>{avg ?? "–"}<span className="star">★</span></b><span>average rating</span></div>
        <div className="card tile">
          <b>{r?.theme_coverage ? `${r.theme_coverage.matched_pct}%` : "…"}</b>
          <span>{r?.theme_coverage ? `matched to a theme (${r.theme_coverage.matched.toLocaleString("en-IN")})` : "matched to a theme (clustering…)"}</span>
        </div>
        <div className="card tile"><b className="warm-text">{fees.find((f) => f.key === feeKey)?.n ?? 0}</b><span>reviews mention: {fees.find((f) => f.key === feeKey)?.label ?? "charges"}</span></div>
      </div>

      <div className="grid two">
        <section className="card">
          <h3>Theme map</h3>
          <p className="sub">Up to 5 themes · real review counts · top 3 ranked</p>
          {r ? (
            <>
              <ThemeMap themes={r.themes} top3={r.top_3_themes} />
              {r.theme_coverage && (
                <p className="note">{(r.theme_coverage.total - r.theme_coverage.matched).toLocaleString("en-IN")} short or general reviews matched no theme. Each review counts toward its best-matching theme.</p>
              )}
            </>
          ) : (
            <Pending running={p.running} elapsed={p.elapsed} what="Clustering themes with Gemini" />
          )}
        </section>
        <section className="card">
          <h3>Star split</h3>
          <p className="sub">How the {split.rated.toLocaleString("en-IN")} rated reviews score the app</p>
          <StarSplit counts={split.counts} total={split.rated} />
          <div className="chips" style={{ marginTop: 14 }}>
            <span className="chip ok">{split.happy}% happy (4–5★)</span>
            <span className="chip over">{split.unhappy}% unhappy (1–2★)</span>
          </div>
        </section>
      </div>

      {weeks.length > 1 && (
        <section className="card" style={{ marginTop: 16 }}>
          <h3>Week by week</h3>
          <p className="sub">Two views of the same weeks: review volume and average rating</p>
          <div className="grid two">
            <figure className="fig"><figcaption>Reviews per week</figcaption><WeeklyVolume weeks={weeks} /></figure>
            <figure className="fig"><figcaption>Average rating per week</figcaption><WeeklyRating weeks={weeks} /></figure>
          </div>
        </section>
      )}

      <div className="section-title">
        <div className="eyebrow">Voice of the user</div>
        <h2 className="h small">3 real quotes, word for word</h2>
      </div>
      {r ? (
        <div className="quotes3">
          {r.quotes.map((q) => (
            <figure key={q.review_id + q.quote.slice(0, 8)} className="card qcard">
              <span className="qmark" aria-hidden>“</span>
              <blockquote>{q.quote}</blockquote>
              <figcaption>
                <span className="tag">{q.theme}</span>
                <span className="muted small">{q.rating ? `${q.rating}★` : ""}{q.date ? ` · ${fmtDate(q.date)}` : ""} · {q.review_id}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="card"><Pending running={p.running} elapsed={p.elapsed} what="Selecting and verifying quotes" /></div>
      )}

      <section className="card" style={{ marginTop: 16 }}>
        <div className="row between">
          <div>
            <h3>The fee users find most confusing</h3>
            <p className="sub">Reviews mentioning each charge · how many sound confused or upset</p>
          </div>
          {r && <span className="tag warm-tag">Selected for the explainer</span>}
        </div>
        <FeePanel rows={fees} selectedKey={feeKey} />
        {r && (
          <div className="callout">
            <span className="k">Model&apos;s read of the confusion</span>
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
      {running ? <><span className="spinner" /> {what}… {elapsed}s <span className="muted small">(usually 1–2 min)</span></> : <span className="muted">Not available. Run the analysis again.</span>}
      <div className="skel" /><div className="skel" /><div className="skel short" />
    </div>
  );
}

/* ================================================================== Pulse */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn ghost sm" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); }}>
      {done ? "✓ Copied" : label}
    </button>
  );
}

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
          <div className="eyebrow">Step 03 · Pulse</div>
          <h2 className="h">Your weekly pulse is ready</h2>
          <p className="muted">An internal note for the product team, and a neutral fee explainer for support.</p>
        </div>
        <button className="btn primary lg" onClick={onNext}>Review &amp; approve →</button>
      </div>

      <div className="grid two">
        <section className="card">
          <div className="row between">
            <div><h3>Weekly product pulse</h3><p className="sub">Themes, quotes, one key observation, 3 actions</p></div>
            <div className={`counter ${over ? "bad" : ""}`}><b>{r.pulse_word_count}</b><span>of 250 words</span></div>
          </div>
          <div className="meter" aria-hidden><div style={{ width: `${Math.min(100, (r.pulse_word_count / 250) * 100)}%` }} /></div>
          <Markdown text={r.pulse} />
          <CopyButton text={r.pulse.replace(/\*\*/g, "")} label="Copy pulse" />
        </section>

        <section className="card explainer">
          <div className="row between">
            <div><h3>Fee explainer</h3><p className="sub">Neutral facts · official links only</p></div>
          </div>
          <div className="chips">
            <span className="chip">{r.explainer.bullets.length} bullets</span>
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
          <CopyButton text={explainerText(r)} label="Copy explainer" />
        </section>
      </div>

      <div className="foot-actions">
        <button className="btn ghost" onClick={onBack}>← Insights</button>
        <button className="btn primary lg" onClick={onNext}>Review &amp; approve →</button>
      </div>
    </section>
  );
}

/* ================================================================== Approve */
function ApproveStep({ result: r, decision, setDecision, onNewRun }: {
  result: PulseResult; decision: DecisionResult | null; setDecision: (d: DecisionResult) => void; onNewRun: () => void;
}) {
  const [name, setName] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "reject">(null);
  const [err, setErr] = useState<ApiError | null>(null);

  async function decide(approved: boolean) {
    if (!name.trim()) { setErr({ error: "Add your name so the decision is recorded." }); return; }
    setErr(null); setBusy(approved ? "approve" : "reject");
    try {
      const d = await api<DecisionResult>("/api/decision", {
        method: "POST",
        body: JSON.stringify({ resume_url: r.resume_url, approved, approver_name: name.trim(), draft_to: draftTo.trim() }),
      });
      setDecision({ ...d, status: approved ? "saved" : "rejected", approver_name: d.approver_name ?? name.trim() });
    } catch (e) { setErr(e as ApiError); }
    finally { setBusy(null); }
  }

  const done = decision?.status === "saved";
  const rejected = decision?.status === "rejected";
  const actionState = (i: number) => (done ? "done" : busy === "approve" ? (i === 0 ? "run" : "wait") : rejected ? "skip" : "wait");

  return (
    <section>
      <div className="step-head">
        <div>
          <div className="eyebrow">Step 04 · Approve</div>
          <h2 className="h">Nothing runs without you</h2>
          <p className="muted">Approve to run two actions. The email is only drafted, never sent.</p>
        </div>
      </div>

      <div className="grid two">
        <section className="card">
          <h3>Actions</h3>
          <ol className="actions">
            <li className={actionState(0)}>
              <span className="a-ico" aria-hidden>{actionState(0) === "done" ? "✓" : actionState(0) === "run" ? <span className="spinner" /> : actionState(0) === "skip" ? "–" : "1"}</span>
              <div>
                <code>notes.append_entry</code> <span className="muted small">→ Google Doc log</span>
                <p className="muted small">Adds the date, top themes, weekly pulse, fee issue, explanation bullets and source links, plus who approved it.</p>
              </div>
            </li>
            <li className={actionState(1)}>
              <span className="a-ico" aria-hidden>{actionState(1) === "done" ? "✓" : actionState(1) === "skip" ? "–" : "2"}</span>
              <div>
                <code>gmail.create_draft</code> <span className="muted small">→ Gmail drafts</span>
                <p className="muted small">Subject: {r.email_subject}. Body: the pulse plus the fee snippet. Not sent.</p>
              </div>
            </li>
          </ol>
          <details className="details">
            <summary>See the exact data that will be saved</summary>
            <pre>{JSON.stringify({ ...r.record, weekly_pulse: r.record.weekly_pulse }, null, 2)}</pre>
          </details>
        </section>

        <section className="card">
          {!decision ? (
            <>
              <h3>Your decision</h3>
              <label className="field">
                <span>Your name <em>(required)</em></span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Recorded with the decision" maxLength={80} />
              </label>
              <label className="field">
                <span>Draft to <em>(optional)</em></span>
                <input type="email" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} placeholder="team@example.com" />
              </label>
              <div className="status-line" aria-live="polite">
                {busy === "approve" ? "Running actions…" : busy === "reject" ? "Recording rejection…" : "Waiting for approval"} · 0 of 2 actions run
              </div>
              {err && <div className="error" role="alert">{err.error}{err.detail && <small>{err.detail}</small>}</div>}
              <div className="row">
                <button className="btn danger" onClick={() => decide(false)} disabled={!!busy}>{busy === "reject" && <span className="spinner" />}Reject</button>
                <button className="btn primary" onClick={() => decide(true)} disabled={!!busy}>{busy === "approve" && <span className="spinner" />}Approve &amp; run actions</button>
              </div>
            </>
          ) : (
            <div className="result">
              <div className={`icon ${done ? "ok" : "no"}`} aria-hidden>{done ? "✓" : "–"}</div>
              <h3>{done ? "2 of 2 actions run" : "Rejected · 0 of 2 actions run"}</h3>
              <p className="muted">
                {done
                  ? `Approved by ${decision.approver_name}. The entry was appended to the Google Doc and a Gmail draft was created${decision.draft_to ? ` to ${decision.draft_to}` : ""}. Nothing was sent.`
                  : `Rejected by ${decision.approver_name}. No document was changed and no draft was created.`}
              </p>
              <div className="row">
                {done && decision.doc_url && <a className="btn primary" href={decision.doc_url} target="_blank" rel="noreferrer">Open Google Doc</a>}
                {done && <a className="btn ghost" href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noreferrer">Open Gmail drafts</a>}
                <button className="btn ghost" onClick={onNewRun}>New run</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
