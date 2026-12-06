"""Phase 1: fetch and clean recent Groww Play Store reviews.

Usage:
    .venv/bin/python scripts/scrape_reviews.py --weeks 12 --max 4000

Outputs:
    data/reviews_raw.csv     - everything fetched in the window (no usernames)
    data/reviews_clean.csv   - deduped, English, >=5 words; input for n8n
    data/reviews_sample.csv  - 20-row sample for the deliverable
    data/fee_keyword_scan.csv - how often each fee/charge keyword appears
"""
import argparse
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from google_play_scraper import Sort, reviews
from langdetect import DetectorFactory, LangDetectException, detect

DetectorFactory.seed = 0
APP_ID = "com.nextbillion.groww"
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

FEE_KEYWORDS = {
    "exit_load": r"exit\s*load",
    "brokerage": r"brokerage",
    "dp_charge": r"\bdp\b|depository",
    "stamp_duty": r"stamp\s*duty",
    "amc_maintenance": r"\bamc\b|maintenance\s*(charge|fee)",
    "gst": r"\bgst\b",
    "stt": r"\bstt\b",
    "expense_ratio": r"expense\s*ratio",
    "hidden_charge": r"hidden\s*(charge|fee|cost)",
    "deducted": r"deduct",
    "charge_generic": r"\bcharge[sd]?\b",
    "fee_generic": r"\bfees?\b",
    "mtf_interest": r"\bmtf\b|interest",
    "penalty": r"penalt",
}

PII_PATTERNS = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "[email]"),
    (re.compile(r"(?<!\d)(\+?91[\s-]?)?[6-9]\d{9}(?!\d)"), "[phone]"),
    (re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b"), "[pan]"),
]


def fetch(weeks: int, max_reviews: int) -> pd.DataFrame:
    cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(weeks=weeks)
    rows, token = [], None
    while len(rows) < max_reviews:
        batch, token = reviews(
            APP_ID, lang="en", country="in", sort=Sort.NEWEST,
            count=200, continuation_token=token,
        )
        if not batch:
            break
        rows.extend(batch)
        oldest = min(r["at"] for r in batch)
        print(f"fetched {len(rows)} (oldest so far {oldest:%Y-%m-%d})")
        if oldest < cutoff or token is None:
            break
    df = pd.DataFrame(rows)
    df = df[df["at"] >= cutoff]
    return pd.DataFrame({
        "review_id": df["reviewId"],
        "date": df["at"].dt.strftime("%Y-%m-%d"),
        "rating": df["score"],
        "review_text": df["content"].fillna(""),
        "app_version": df["reviewCreatedVersion"].fillna(""),
        "thumbs_up": df["thumbsUpCount"],
    })


def scrub(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    for pat, repl in PII_PATTERNS:
        text = pat.sub(repl, text)
    return text


def is_english(text: str) -> bool:
    try:
        return detect(text) == "en"
    except LangDetectException:
        return False


def clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["review_text"] = df["review_text"].map(scrub)
    df = df.drop_duplicates(subset="review_id")
    df = df.drop_duplicates(subset="review_text")
    df = df[df["review_text"].str.split().str.len() >= 5]
    df = df[df["review_text"].map(is_english)]
    return df.sort_values("date", ascending=False).reset_index(drop=True)


def keyword_scan(df: pd.DataFrame) -> pd.DataFrame:
    text = df["review_text"].str.lower()
    out = []
    for name, pat in FEE_KEYWORDS.items():
        mask = text.str.contains(pat, regex=True)
        out.append({
            "keyword": name,
            "mentions": int(mask.sum()),
            "avg_rating": round(df.loc[mask, "rating"].mean(), 2) if mask.any() else None,
        })
    return pd.DataFrame(out).sort_values("mentions", ascending=False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--max", type=int, default=4000)
    args = ap.parse_args()

    DATA.mkdir(exist_ok=True)
    raw = fetch(args.weeks, args.max)
    raw.to_csv(DATA / "reviews_raw.csv", index=False)

    cleaned = clean(raw)
    cleaned.to_csv(DATA / "reviews_clean.csv", index=False)
    cleaned.sample(min(20, len(cleaned)), random_state=7).to_csv(
        DATA / "reviews_sample.csv", index=False)

    scan = keyword_scan(cleaned)
    scan.to_csv(DATA / "fee_keyword_scan.csv", index=False)

    print(f"\nraw: {len(raw)}  clean: {len(cleaned)}")
    print(f"date range: {cleaned['date'].min()} -> {cleaned['date'].max()}")
    print("rating distribution:\n", cleaned["rating"].value_counts().sort_index())
    print("\nfee keyword scan:\n", scan.to_string(index=False))


if __name__ == "__main__":
    main()
