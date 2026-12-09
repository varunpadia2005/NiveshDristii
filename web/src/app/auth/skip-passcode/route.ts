import { NextResponse } from "next/server";
import {
  isPasscodeSet, safeReturnPath, skipPasscodeSetup, userDirectory,
} from "@/lib/auth-core.mjs";
import { isLocalRequest, rejectOrigin } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return rejectOrigin();
  const directory = userDirectory();
  if (await isPasscodeSet(directory)) {
    return NextResponse.json({ error: "A passcode is already set." }, { status: 409 });
  }
  const body: unknown = await request.json().catch(() => null);
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  await skipPasscodeSetup(directory);
  return NextResponse.json({ ok: true, returnTo: safeReturnPath(input.returnTo) }, {
    headers: { "Cache-Control": "no-store" },
  });
}
