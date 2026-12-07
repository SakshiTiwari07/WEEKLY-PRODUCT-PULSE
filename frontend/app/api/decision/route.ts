import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { isAllowedResumeUrl, readJsonOrText } from "@/lib/n8n";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { resume_url?: string; approved?: boolean; approver_name?: string; draft_to?: string };
  if (typeof body.approved !== "boolean" || !body.resume_url) {
    return NextResponse.json({ error: "resume_url and approved are required" }, { status: 400 });
  }
  const approver_name = String(body.approver_name || "").trim().slice(0, 80);
  const draft_to = String(body.draft_to || "").trim().slice(0, 200);
  if (!approver_name) return NextResponse.json({ error: "Add your name so the decision is recorded." }, { status: 400 });
  if (draft_to && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(draft_to)) {
    return NextResponse.json({ error: "Draft to must be a single valid email address (or leave it empty)." }, { status: 400 });
  }
  if (process.env.MOCK_N8N === "1") {
    await new Promise((r) => setTimeout(r, 1500));
    return NextResponse.json(
      body.approved
        ? { status: "saved", doc_url: "https://docs.google.com/", draft_id: "mock", date: "2026-12-07", approver_name, draft_to: draft_to || null }
        : { status: "rejected", approver_name },
    );
  }
  if (!isAllowedResumeUrl(body.resume_url)) {
    return NextResponse.json({ error: "resume_url is not on the configured n8n instance" }, { status: 400 });
  }

  let res: Response;
  try {
    res = await fetch(body.resume_url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ approved: body.approved, approver_name, draft_to }),
      cache: "no-store",
      signal: AbortSignal.timeout(110_000),
    });
  } catch (e) {
    return NextResponse.json({ error: `Could not reach n8n: ${(e as Error).message}` }, { status: 502 });
  }

  const { json, text } = await readJsonOrText(res);
  if (!res.ok) {
    const hint =
      res.status === 404 || res.status === 409
        ? "This run is no longer waiting for approval (it expired after 2 hours or was already decided). Start a new run."
        : "n8n could not save the outputs. Open Executions in n8n to see which node failed.";
    return NextResponse.json({ error: hint, detail: text.slice(0, 300) }, { status: 502 });
  }
  return NextResponse.json(json ?? { status: body.approved ? "saved" : "rejected" });
}
