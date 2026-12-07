export type Theme = {
  name: string;
  description?: string;
  sentiment?: string;
  keywords?: string[];
  review_count?: number;
  share_pct?: number;
  avg_rating?: number | null;
};
export type Quote = { theme: string; quote: string; review_id: string; rating?: number | null; date?: string | null; verified?: string };

export type PulseRecord = {
  date: string;
  top_themes: string[];
  weekly_pulse: string;
  identified_fee_issue: string;
  explanation_bullets: string[];
  source_links: string[];
};

export type PulseResult = {
  meta: { review_count: number; date_from: string; date_to: string; source?: string };
  themes: Theme[];
  theme_coverage?: { matched: number; total: number; matched_pct: number };
  top_3_themes: string[];
  quotes: Quote[];
  fee_issue: { category: string; name: string; user_confusion: string; mention_count?: number };
  key_observation?: string;
  pulse: string;
  pulse_word_count: number;
  explainer: { title: string; bullets: string[]; source_links: string[]; last_checked: string };
  email_subject: string;
  record: PulseRecord;
  resume_url: string;
  execution_id?: string;
};

export type DecisionResult = {
  status: "saved" | "rejected";
  doc_url?: string;
  draft_id?: string | null;
  approver_name?: string | null;
  draft_to?: string | null;
  date?: string;
};
