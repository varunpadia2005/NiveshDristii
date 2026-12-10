import { NextResponse } from "next/server";
import {
  cookieValue, isPasscodeSet, lockoutStatus, readSessionSecret,
  refreshSessionCookie, userDirectory, verifySessionCookie,
} from "@/lib/auth-core.mjs";
import { applySessionCookie } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const directory = userDirectory();
  const configured = await isPasscodeSet(directory);
  const lockout = await lockoutStatus(directory);
  const secret = configured ? await readSessionSecret(directory) : null;
  const cookie = cookieValue(request.headers.get("cookie"));
  const payload = secret ? verifySessionCookie(cookie, secret) : null;
  const response = NextResponse.json({
    configured,
    authenticated: !configured || Boolean(payload),
    retryAfter: lockout.wait_seconds,
  }, { headers: { "Cache-Control": "no-store" } });
  if (request.headers.get("x-nd-activity") === "1" && payload && secret && cookie) {
    const refreshed = refreshSessionCookie(cookie, secret);
    if (refreshed) return applySessionCookie(response, refreshed, request);
  }
  return response;
}
