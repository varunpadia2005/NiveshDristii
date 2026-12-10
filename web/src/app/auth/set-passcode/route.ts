import { NextResponse } from "next/server";
import { clearPasscodeSetupSkip, safeReturnPath, setPasscode, readSessionSecret, signSessionCookie, userDirectory } from "@/lib/auth-core.mjs";
import { applySessionCookie, isLocalRequest, rejectOrigin } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return rejectOrigin();
  const body: unknown = await request.json().catch(() => null);
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (typeof input.passcode !== "string" || input.passcode.length < 8 || input.passcode.length > 1024) {
    return NextResponse.json({ error: "Use a passcode with at least 8 characters." }, {
      status: 400, headers: { "Cache-Control": "no-store" },
    });
  }
  if (input.passcode !== input.confirm) {
    return NextResponse.json({ error: "Passcodes do not match." }, {
      status: 400, headers: { "Cache-Control": "no-store" },
    });
  }
  try {
    await setPasscode(input.passcode, userDirectory());
    await clearPasscodeSetupSkip(userDirectory());
    const secret = await readSessionSecret(userDirectory());
    if (!secret) throw new Error("session secret unavailable");
    const response = NextResponse.json({ ok: true, returnTo: safeReturnPath(input.returnTo) });
    return applySessionCookie(response, signSessionCookie(secret), request);
  } catch {
    return NextResponse.json({ error: "A local passcode is already set or could not be saved." }, {
      status: 409, headers: { "Cache-Control": "no-store" },
    });
  }
}
