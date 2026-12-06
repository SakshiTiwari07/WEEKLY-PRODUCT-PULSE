"""Phase 1 (part 2): rough keyword theme sizing + a compact CSV for the n8n LLM step.

Usage:
    .venv/bin/python scripts/prepare_n8n_input.py

Outputs:
    data/reviews_n8n.csv        - <=500 most informative reviews (what n8n sends to the LLM)
    data/theme_baseline.csv     - keyword-based theme counts, used to sanity-check LLM themes
"""
from pathlib import Path

import pandas as pd

DATA = Path(__file__).resolve().parent.parent / "data"

# Keyword baseline only: the real clustering is done by the LLM in n8n.
THEMES = {
    "Charges & hidden deductions": r"charge|brokerage|brokrage|deduct|hidden|\bfees?\b|\bdp\b|\bamc\b|\bgst\b|\bstt\b|ddpi",
    "Withdrawals & fund delays": r"withdraw|not credited|refund|add(?:ed)? money|us stock|pending|settle",
    "Customer support": r"support|customer care|customer service|executive|ticket|no response|chat",
    "App performance & order execution": r"lag|slow|glitch|crash|hang|not working|stuck|loading|execut|stop ?loss|\bsl\b|server|bug",
    "MTF / F&O risk & square-off": r"\bmtf\b|square.?off|f&o|fno|f ?& ?o|margin|pledg|option",
}


def main():
    df = pd.read_csv(DATA / "reviews_clean.csv")
    text = df["review_text"].str.lower()

    rows = []
    for name, pat in THEMES.items():
        mask = text.str.contains(pat, regex=True)
        rows.append({
            "theme": name,
            "reviews": int(mask.sum()),
            "share_of_1_2_star": round((mask & (df.rating <= 2)).sum() / (df.rating <= 2).sum() * 100, 1),
            "avg_rating": round(df.loc[mask, "rating"].mean(), 2),
        })
    baseline = pd.DataFrame(rows).sort_values("reviews", ascending=False)
    baseline.to_csv(DATA / "theme_baseline.csv", index=False)
    print(baseline.to_string(index=False))

    # Compact LLM input: pain points weighted, plus some positives for balance.
    df["words"] = df["review_text"].str.split().str.len()
    informative = df[df.words >= 8]
    neg = informative[informative.rating <= 3].sort_values(["thumbs_up", "words"], ascending=False).head(400)
    pos = informative[informative.rating >= 4].sort_values(["thumbs_up", "words"], ascending=False).head(100)
    out = pd.concat([neg, pos]).drop(columns="words").sort_values("date", ascending=False)
    out.to_csv(DATA / "reviews_n8n.csv", index=False)
    print(f"\nreviews_n8n.csv: {len(out)} rows, {out.date.min()} -> {out.date.max()}, "
          f"~{int(out.review_text.str.len().sum() / 4)} tokens")


if __name__ == "__main__":
    main()
