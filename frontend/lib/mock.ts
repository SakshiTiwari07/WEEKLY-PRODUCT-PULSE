import type { PulseResult } from "./types";

// Replays the first real workflow run (2026-12-07) so the UI can be developed without n8n.
// Enabled only when MOCK_N8N=1.
export const MOCK_RESULT: PulseResult = {
  meta: { review_count: 2263, date_from: "2026-09-13", date_to: "2026-12-05", source: "Collected · 12 weeks · all ratings (mock)" },
  // Counts below are real: test keywords applied to the 2,263 collected reviews (harness run, 2026-12-07).
  themes: [
    { name: "App Lag and Technical Glitches", description: "App freezing and delayed order executions during peak hours.", sentiment: "negative", keywords: ["lag", "slow", "glitch", "crash", "stuck"], review_count: 255, share_pct: 11, avg_rating: 2.2 },
    { name: "Customer Support Unresponsiveness", description: "Slow service heavily reliant on unhelpful automated bots.", sentiment: "negative", keywords: ["customer care", "support", "ticket"], review_count: 196, share_pct: 9, avg_rating: 1.8 },
    { name: "Hidden Charges and Fee Confusion", description: "Unexpected deductions and unclear fee structures.", sentiment: "negative", keywords: ["charge", "brokerage", "deduct"], review_count: 189, share_pct: 8, avg_rating: 2.6 },
    { name: "Withdrawal and Fund Delays", description: "Withdrawals and US-stock fund transfers take days.", sentiment: "negative", keywords: ["withdraw", "refund", "pending"], review_count: 65, share_pct: 3, avg_rating: 2.7 },
    { name: "Easy to Use for Beginners", description: "Clean, simple interface praised by new investors.", sentiment: "positive", keywords: ["easy", "simple", "user friendly"], review_count: 543, share_pct: 24, avg_rating: 4.8 },
  ],
  theme_coverage: { matched: 1248, total: 2263, matched_pct: 55 },
  top_3_themes: ["App Lag and Technical Glitches", "Customer Support Unresponsiveness", "Hidden Charges and Fee Confusion"],
  quotes: [
    { theme: "App Lag and Technical Glitches", quote: "totally frustrating. don't take entry based on their app chart. full lagging. you will lose all your capital.", review_id: "mock0001", rating: 1, date: "2026-11-18" },
    { theme: "Customer Support Unresponsiveness", quote: "It was 5 star until now. My order got rejected so I tried approaching customer care and the process is horrible.", review_id: "mock0002", rating: 1, date: "2026-10-29" },
    { theme: "Hidden Charges and Fee Confusion", quote: "clean UI but they play a dirty trick to scam new users/investors by not showing DP charges while selling a stock", review_id: "a8185ee1", rating: 1, date: "2026-11-20" },
  ],
  fee_issue: {
    category: "sell_side_charges",
    name: "Charges deducted when selling shares",
    user_confusion: "Users do not see DP charges, brokerage and statutory charges before selling, so the credited amount is lower than expected.",
    mention_count: 95,
  },
  key_observation: "Performance instability and opaque sell-side charges during volatile hours are driving severe negative sentiment.",
  pulse: `**Weekly Product Pulse: Groww (2026-09-13 to 2026-12-04, 500 reviews)**

**Top themes**
- App Lag and Technical Glitches: App freezing and delayed order executions during peak hours (~130 reviews).
- Customer Support Unresponsiveness: Extremely slow service heavily reliant on unhelpful automated bots (~115 reviews).
- Hidden Charges and Fee Confusion: Frustration over unexpected high deductions and unclear fee structures (~95 reviews).

**What users are saying**
- "totally frustrating. don't take entry based on their app chart. full lagging. you will lose all your capital." (App Lag and Technical Glitches, 1★)
- "It was 5 star until now. My order got rejected so I tried approaching customer care and the process is horrible." (Customer Support Unresponsiveness, 1★)
- "clean UI but they play a dirty trick to scam new users/investors by not showing DP charges while selling a stock" (Hidden Charges and Fee Confusion, 1★)

**Key observation**
- Performance instability and opaque sell-side charges during volatile hours are driving severe negative sentiment.

**Action ideas**
1. Display DP and sell-side charges clearly upfront before any stock selling order is executed.
2. Optimize peak-hour app performance and chart rendering to prevent freezing and lag.
3. Overhaul customer support workflows to reduce response times and minimize unhelpful automated bot loops.`,
  pulse_word_count: 196,
  explainer: {
    title: "Charges deducted when you sell shares",
    bullets: [
      "When you sell delivery shares, DP charges, brokerage, statutory charges and GST are deducted from the sale amount.",
      "DP charges are levied per sell transaction of delivery shares: a depository charge of Rs 3.5 (Rs 3.25 for women account holders) plus a Groww charge of Rs 16.5.",
      "Equity brokerage is Rs 20 or 0.1% per executed order, whichever is lower, with a minimum of Rs 5.",
      "For equity delivery, STT is 0.1% on buy and sell, stamp duty is 0.015% on buy, and exchange and SEBI turnover charges apply on both sides.",
      "18% GST applies on brokerage, DP charges, exchange transaction charges and SEBI turnover charges.",
      "These charges are fixed per order or per sell transaction, so they form a larger share of small trades; the brokerage calculator estimates them before you trade.",
    ],
    source_links: ["https://groww.in/pricing", "https://groww.in/calculators/brokerage-calculator"],
    last_checked: "2026-12-06",
  },
  email_subject: "Weekly Product Pulse + Customer Clarification — 2026-12-07",
  record: {
    date: "2026-12-07",
    top_themes: ["App Lag and Technical Glitches", "Customer Support Unresponsiveness", "Hidden Charges and Fee Confusion"],
    weekly_pulse: "(the weekly pulse text above)",
    identified_fee_issue: "Charges deducted when selling shares: users do not see DP charges, brokerage and statutory charges before selling. (95 mentions)",
    explanation_bullets: ["(the 6 explainer bullets above)"],
    source_links: ["https://groww.in/pricing", "https://groww.in/calculators/brokerage-calculator"],
  },
  resume_url: "mock://resume",
  execution_id: "mock",
};
