# Phase 0: Setup (n8n Cloud)

**Workspace:** https://tiwarisakshi.app.n8n.cloud

## 1. Review data source

n8n Cloud can't read files on your computer, so the workflow downloads the review CSV from this repo with an **HTTP Request** node:

```
https://raw.githubusercontent.com/SakshiTiwari07/WEEKLY-PRODUCT-PULSE/main/data/reviews_n8n.csv
```

To use new data, rerun the Phase 1 scripts, then commit and push. The workflow picks up the new file on its next run. The repo must stay **public** for this URL to work.

## 2. LLM credential

In n8n, go to **Overview → Create → Credential**. Pick one of these:
- **OpenAI**: n8n Cloud trials include free OpenAI credits for AI nodes; if you use them, no key is needed.
- **Anthropic** (API key from console.anthropic.com)
- **Google Gemini (PaLM) API** (API key from aistudio.google.com, which has a free tier)

Click **Test** or **Save** and check that it connects.

## 3. Google credentials

On n8n Cloud, Google sign-in is built in, so you don't need a Google Cloud project. For each credential below, create it and click **Sign in with Google**:
- **Google Docs OAuth2 API**
- **Gmail OAuth2 API**

Use the same Google account for both.

## 4. Log document

1. Create a Google Doc named **"Weekly Product Pulse Log"**.
2. Copy its ID from the URL: `docs.google.com/document/d/<THIS_PART>/edit`.
3. Keep the ID for Phase 2. The Google Docs node appends to this doc.

## Checklist

- [ ] Logged in to https://tiwarisakshi.app.n8n.cloud
- [ ] LLM credential saved and tested
- [ ] Google Docs OAuth2 credential connected
- [ ] Gmail OAuth2 credential connected
- [ ] Log doc created and its ID noted
