# Weekly Product Pulse + Fee Explainer (Groww)

An n8n workflow that turns raw Google Play reviews of **Groww** into:
1. an internal **Weekly Product Pulse** (250 words or fewer: themes, real quotes, key observation, 3 action ideas), and
2. a **fee explainer** for the charge users misunderstand most (6 or fewer neutral bullets, 2 official links, "Last checked").

It then saves both to a Google Doc log and a Gmail draft, **only after a human approves**.

## Fee issue identified from reviews

**Charges deducted when selling shares (DP charges, brokerage and statutory charges).** Users don't see these before selling, so the amount credited is lower than they expected.

- In the 12-week dataset (2,263 clean reviews), "charge" appears in 164 reviews and "brokerage" in 66.
  - Reviews mentioning "hidden charges" average **1.73★**, the lowest of any fee keyword.
  - Exit load has 0 mentions.
- In the workflow run, the LLM independently ranked "Hidden Charges and Fee Confusion" as a top-3 theme (~95 of 500 reviews).
- Example: *"clean UI but they play a dirty trick to scam new users/investors by not showing DP charges while selling a stock"* (1★)

Full analysis: [docs/phase1_findings.md](docs/phase1_findings.md)

## How it works

```
GitHub (data/reviews_n8n.csv)
  └─ n8n Cloud workflow "Weekly Product Pulse - Groww"
      Fetch CSV → Prepare reviews (12-week window)
      → Step 1 (Gemini): ≤5 themes, top 3, 3 quotes, fee issue (JSON)
      → Validate insights: theme counts; quotes repaired to exact review text
      → Fee facts library: only facts checked against groww.in/pricing
      → Step 2 (Gemini): weekly pulse → auto-shorten if over 250 words
      → Step 3 (Gemini): fee explainer, using approved facts only
      → Assemble outputs (record JSON, Doc text, email HTML)
      → ✋ APPROVAL - email me (Gmail "send and wait": Approve / Reject)
          ├─ Approve → Append to Google Doc → Create Gmail draft (never sent)
          └─ Reject  → nothing is saved
```

## Where the approval happens

In the **`APPROVAL - email me`** node (Gmail *Send and Wait for Response*, double approval):
- The workflow **pauses** there and emails the approver the full pulse and fee explainer, with **Approve** and **Reject** buttons.
- The two tool actions, **Append to Google Doc** and **Create Gmail draft**, run only on the *Approved* branch of the `Approved?` IF node.
- The email is created as a **draft only**. Nothing is sent automatically.

The appended Doc entry contains a readable version plus this JSON record:

```json
{ "date", "top_themes", "weekly_pulse", "identified_fee_issue", "explanation_bullets", "source_links" }
```

## How to run

**Requirements:** an n8n Cloud account (or self-hosted n8n), a Gemini API key, and a Google account.

1. In n8n, go to **Create Workflow → ⋯ → Import from File** and choose [n8n/weekly_pulse_workflow.json](n8n/weekly_pulse_workflow.json).
2. Create the credentials: **Google Gemini (PaLM) API**, **Google Docs OAuth2**, **Gmail OAuth2**. See [docs/setup.md](docs/setup.md).
3. Open the **Config** node and set:
   - `approver_email`
   - `doc_id` (the ID of your Google Doc log)
   - `csv_url` (only if you use another dataset)
4. Select a credential on each of these nodes: **Gemini Chat Model**, **APPROVAL - email me**, **Append to Google Doc**, **Create Gmail draft**.
5. Click **Execute workflow**. When the approval email arrives, click **Approve**.
6. Check the Google Doc (new dated entry) and **Gmail → Drafts**.

The workflow also has a **Monday 09:00 IST** schedule trigger, which runs once you activate the workflow.

### Refreshing the review data (optional)

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/scrape_reviews.py --weeks 12 --max 12000
.venv/bin/python scripts/prepare_n8n_input.py
git add data && git commit -m "data refresh" && git push
```

To change the workflow itself, edit [scripts/build_n8n_workflow.py](scripts/build_n8n_workflow.py) and run `python3 scripts/build_n8n_workflow.py`. This regenerates the workflow JSON.

## Guardrails

| Risk | Guardrail |
|---|---|
| Invented quotes | Every quote is checked against the review text. A reworded quote is replaced with the exact sentence from the cited review |
| Invented fee facts or links | The LLM may only restate facts in the **Fee facts library** node. The source links are fixed there, not written by the LLM |
| Pulse too long | Word count is checked. Over 250 words triggers an automatic rewrite, and the run stops if it is still over |
| Personal data | Usernames are never stored. Emails and phone numbers in review text are masked |
| Unwanted actions | No Doc write or draft without explicit approval. No email is ever sent |

## Deliverables

| Deliverable | Location |
|---|---|
| Working prototype | n8n workflow ([JSON](n8n/weekly_pulse_workflow.json)) + demo video |
| Weekly product pulse | [outputs/weekly_pulse.md](outputs/weekly_pulse.md) |
| Fee explainer | [outputs/fee_explainer.md](outputs/fee_explainer.md) |
| Notes/Doc snippet | [docs/screenshots/](docs/screenshots/) |
| Email draft | [outputs/email_draft.md](outputs/email_draft.md) + screenshot |
| Reviews CSV sample | [data/reviews_sample.csv](data/reviews_sample.csv) (full set: [data/reviews_clean.csv](data/reviews_clean.csv)) |
| Source list | [docs/sources.md](docs/sources.md) |

## Repo layout

```
data/      review CSVs (raw, clean, n8n input, sample) + keyword scans
scripts/   scraper, n8n input prep, workflow generator
n8n/       importable workflow JSON
outputs/   pulse, fee explainer, email draft
docs/      phase 1 findings, setup guide, sources, screenshots
```
