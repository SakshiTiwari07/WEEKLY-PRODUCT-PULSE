# Phase 1: Review data and pre-analysis

**Product:** Groww (Android, `com.nextbillion.groww`)
**Source:** Google Play Store public reviews, English, India storefront
**Window:** 2026-09-13 → 2026-12-05 (12 weeks)
**Collected on:** 2026-12-06

## Dataset

| File | Rows | What it is |
|---|---|---|
| `data/reviews_raw.csv` | 10,823 | Every review fetched in the window. Usernames are never stored |
| `data/reviews_clean.csv` | 2,263 | Duplicates removed, English only, at least 5 words, emails and phone numbers masked |
| `data/reviews_n8n.csv` | 500 | **Input to the n8n workflow:** the 400 most-upvoted detailed 1–3★ reviews plus 100 4–5★ reviews (~31k tokens) |
| `data/reviews_sample.csv` | 20 | Random sample for the deliverable |
| `data/theme_baseline.csv` | 5 | Keyword-based theme counts, used to sanity-check the LLM's themes |
| `data/fee_keyword_scan.csv` | 14 | Mention counts for each fee or charge keyword |

Columns: `review_id, date, rating, review_text, app_version, thumbs_up`

Most raw reviews were dropped because they were very short ("good app", "nice") or not in English. The ratings in the clean set are polarised: 1★ = 718, 5★ = 1,117.

## Keyword theme baseline (the LLM in n8n should land close to this)

| Theme | Reviews | Avg ★ |
|---|---|---|
| App performance & order execution | 318 | 2.20 |
| Customer support | 247 | 1.79 |
| Charges & hidden deductions | 211 | 2.48 |
| MTF / F&O risk & square-off | 210 | 2.75 |
| Withdrawals & fund delays | 114 | 2.34 |

## Fee confusion found in the reviews

**Issue: charges taken when selling stocks (DP charge, brokerage and statutory charges) are not visible before the user sells, so the amount credited is lower than expected.**

Evidence:
- "charge" appears in 164 reviews (avg 2.35★), "brokerage" in 66 and "hidden charges" in 15 (avg **1.73★**, the lowest of any fee keyword).
- Exit load had **0 mentions**. In this dataset the confusion is about stock-selling charges, not mutual fund fees.

Representative quotes (verbatim):
1. *"Whenever I sell stocks, the per-order charges and other deductions are not clearly displayed. Customers should be able to see the complete brokerage, transaction charges, taxes, and total deductions before confirming every order."* (3★, 2026-11-09, 67 upvotes)
2. *"…not showing DP charges while selling a stock instead they just add a small text to check contract note for full charges…"* (1★, 2026-11-20, 26 upvotes)
3. *"I bought at ₹200, sold at ₹220 after 5–6 days, yet the final amount I received was even lower than my origi[nal]…"* (1★, 2026-09-19, 59 upvotes)

Other fee issues seen less often: MTF interest (32 mentions), the ₹118 DDPI activation fee, auto square-off charges and annual maintenance charges (AMC).

**Fee chosen for the explainer in Step 3:** DP (depository participant) charges and the other deductions on a stock sale.

## Notes for the next phases
- The n8n validator should check that each quote the LLM returns appears word for word in `reviews_n8n.csv`.
- Phase 3 must look up the current DP charge and brokerage on Groww's official pricing page. This file deliberately gives no amounts.
- Candidate official sources: Groww pricing page, CDSL tariff, SEBI investor charter for depository participants, NSE transaction charges.
