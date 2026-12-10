import { NextResponse } from "next/server";
import {
  clearSessionCookie, cookieValue, isPasscodeSet, readSessionSecret,
  refreshSessionCookie, serializeSessionCookie, userDirectory, verifySessionCookie,
} from "@/lib/auth-core.mjs";

export function isLocalRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const target = new URL(request.url);
    return parsed.origin === target.origin &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  } catch { return false; }
}

export function secureRequest(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

export function rejectOrigin(): NextResponse {
  return NextResponse.json({ error: "local request required" }, { status: 403 });
}

export async function authIsConfigured(): Promise<boolean> {
  return isPasscodeSet(userDirectory());
}

export async function validRequestSession(request: Request): Promise<boolean> {
  if (!(await authIsConfigured())) return true;
  const dir = userDirectory();
  const secret = await readSessionSecret(dir);
  return Boolean(verifySessionCookie(cookieValue(request.headers.get("cookie")), secret));
}

export function applySessionCookie(response: NextResponse, value: string, request: Request): NextResponse {
  response.headers.append("Set-Cookie", serializeSessionCookie(value, secureRequest(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function clearBrowserSession(response: NextResponse, request: Request): NextResponse {
  response.headers.append("Set-Cookie", clearSessionCookie(secureRequest(request)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function refreshRequestSession(request: Request): Promise<string | null> {
  if (!(await authIsConfigured())) return null;
  const dir = userDirectory();
  const secret = await readSessionSecret(dir);
  const cookie = cookieValue(request.headers.get("cookie"));
  return secret && cookie ? refreshSessionCookie(cookie, secret) : null;
}
