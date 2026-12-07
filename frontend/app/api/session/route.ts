import { NextResponse } from "next/server";
import { endSession, isAuthed, passcodeMatches, startSession } from "@/lib/auth";

export async function GET() {
  return NextResponse.json({ authed: await isAuthed() });
}

export async function POST(req: Request) {
  const { passcode } = (await req.json().catch(() => ({}))) as { passcode?: string };
  if (!passcode || !passcodeMatches(passcode)) {
    return NextResponse.json({ error: "Wrong passcode" }, { status: 401 });
  }
  await startSession();
  return NextResponse.json({ authed: true });
}

export async function DELETE() {
  await endSession();
  return NextResponse.json({ authed: false });
}
