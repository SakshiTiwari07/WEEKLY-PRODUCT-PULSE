export function n8nConfig() {
  const url = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.N8N_SECRET;
  const header = process.env.N8N_SECRET_HEADER || "x-pulse-secret";
  if (!url || !secret) throw new Error("N8N_WEBHOOK_URL and N8N_SECRET must be set");
  return { url, secret, header, origin: new URL(url).origin };
}

/** Only allow resuming executions on our own n8n instance. */
export function isAllowedResumeUrl(resumeUrl: string): boolean {
  try {
    const u = new URL(resumeUrl);
    return u.origin === n8nConfig().origin && u.pathname.startsWith("/webhook-waiting/");
  } catch {
    return false;
  }
}

export async function readJsonOrText(res: Response): Promise<{ json: unknown; text: string }> {
  const text = await res.text();
  try {
    return { json: JSON.parse(text), text };
  } catch {
    return { json: null, text };
  }
}
