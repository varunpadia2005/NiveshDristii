import { NextResponse } from "next/server";
import {
  clearFailures, isPasscodeSet, lockoutStatus, readSessionSecret,
  recordFailure, safeReturnPath, signSessionCookie, userDirectory, verifyPasscode,
} from "@/lib/auth-core.mjs";
import { applySessionCookie, isLocalRequest, rejectOrigin } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return rejectOrigin();
  const directory = userDirectory();
  if (!(await isPasscodeSet(directory))) {
    return NextResponse.json({ error: "Set a local passcode first." }, {
      status: 409, headers: { "Cache-Control": "no-store" },
    });
  }
  const body: unknown = await request.json().catch(() => null);
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const state = await lockoutStatus(directory);
  if (state.wait_seconds > 0) {
    const response = NextResponse.json({ error: "Unable to unlock locally.", retryAfter: state.wait_seconds }, {
      status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(state.wait_seconds) },
    });
    return response;
  }
  const valid = typeof input.passcode === "string" &&
    await verifyPasscode(input.passcode, directory).catch(() => false);
  if (!valid) {
    const failure = await recordFailure(directory);
    const status = failure.wait_seconds > 0 ? 429 : 401;
    return NextResponse.json({ error: "Unable to unlock locally.", retryAfter: failure.wait_seconds }, {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(failure.wait_seconds > 0 ? { "Retry-After": String(failure.wait_seconds) } : {}),
      },
    });
  }
  const secret = await readSessionSecret(directory);
  if (!secret) {
    return NextResponse.json({ error: "Unable to unlock locally." }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
  await clearFailures(directory);
  const response = NextResponse.json({ ok: true, returnTo: safeReturnPath(input.returnTo) });
  return applySessionCookie(response, signSessionCookie(secret), request);
}
