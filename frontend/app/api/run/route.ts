import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { n8nConfig, readJsonOrText } from "@/lib/n8n";
import { MOCK_RESULT } from "@/lib/mock";

// The n8n analysis takes ~1-2 minutes before it responds.
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = (await req.json().catch(() => ({}))) as { reviews?: unknown[]; source_label?: string };
  const reviews = Array.isArray(input.reviews) ? input.reviews.slice(0, 2500) : [];
  if (!reviews.length) return NextResponse.json({ error: "No reviews selected. Go back to Load and pick a source." }, { status: 400 });

  if (process.env.MOCK_N8N === "1") {
    await new Promise((r) => setTimeout(r, 4000));
    return NextResponse.json(MOCK_RESULT);
  }

  let cfg;
  try {
    cfg = n8nConfig();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: { "content-type": "application/json", [cfg.header]: cfg.secret },
      body: JSON.stringify({ source: "web-app", source_label: String(input.source_label || "web app").slice(0, 120), reviews }),
      cache: "no-store",
      signal: AbortSignal.timeout(290_000),
    });
  } catch (e) {
    return NextResponse.json({ error: `Could not reach n8n: ${(e as Error).message}` }, { status: 502 });
  }

  const { json, text } = await readJsonOrText(res);
  if (!res.ok) {
    const hint =
      res.status === 404
        ? "Webhook not found. Is the n8n workflow published, and is N8N_WEBHOOK_URL the production URL?"
        : res.status === 403 || res.status === 401
          ? "n8n rejected the secret. Check N8N_SECRET matches the Header Auth credential."
          : "The workflow failed. Open Executions in n8n to see which node.";
    return NextResponse.json({ error: hint, detail: text.slice(0, 300) }, { status: 502 });
  }
  const data = json as { pulse?: string; resume_url?: string } | null;
  if (!data || !data.pulse || !data.resume_url) {
    return NextResponse.json(
      { error: "n8n responded, but not with pulse results. Check the 'Send results to app' node.", detail: text.slice(0, 300) },
      { status: 502 },
    );
  }
  return NextResponse.json(data);
}
