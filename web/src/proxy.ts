import { NextRequest, NextResponse } from "next/server";
import {
  cookieValue, isPasscodeSet, readSessionSecret, refreshSessionCookie,
  isPasscodeSetupSkipped, safeReturnPath, serializeSessionCookie,
  shouldRedirectToPasscodeSetup, userDirectory, verifySessionCookie,
} from "@/lib/auth-core.mjs";

function isPublicAsset(pathname: string): boolean {
  return pathname.startsWith("/_next/") || pathname === "/favicon.ico" ||
    pathname === "/robots.txt" || pathname === "/sitemap.xml" ||
    /\.[a-z0-9]{1,8}$/i.test(pathname);
}

function loginRedirect(request: NextRequest): NextResponse {
  const returnTo = safeReturnPath(`${request.nextUrl.pathname}${request.nextUrl.search}`);
  const target = new URL("/login", request.url);
  if (returnTo !== "/") target.searchParams.set("returnTo", returnTo);
  return NextResponse.redirect(target);
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if ((!pathname.startsWith("/api/") && isPublicAsset(pathname)) || pathname === "/design-preview" ||
      pathname.startsWith("/design-preview/") || pathname === "/auth" || pathname.startsWith("/auth/")) {
    return NextResponse.next();
  }
  const directory = userDirectory();
  const configured = await isPasscodeSet(directory);
  if (!configured) {
    const skipped = await isPasscodeSetupSkipped(directory);
    if (!shouldRedirectToPasscodeSetup(pathname, { skipped })) return NextResponse.next();
    const returnTo = safeReturnPath(`${pathname}${request.nextUrl.search}`);
    const target = new URL("/set-passcode", request.url);
    if (returnTo !== "/") target.searchParams.set("returnTo", returnTo);
    return NextResponse.redirect(target);
  }
  if (pathname === "/set-passcode") return loginRedirect(request);
  if (pathname === "/login") return NextResponse.next();
  const secret = await readSessionSecret(directory);
  const cookie = cookieValue(request.headers.get("cookie"));
  if (!secret || !verifySessionCookie(cookie, secret)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "local session required" }, {
        status: 401, headers: { "Cache-Control": "no-store" },
      });
    }
    return loginRedirect(request);
  }
  const refreshed = refreshSessionCookie(cookie!, secret);
  const response = NextResponse.next();
  if (refreshed && !pathname.startsWith("/api/")) {
    response.headers.append("Set-Cookie", serializeSessionCookie(refreshed, request.nextUrl.protocol === "https:"));
  }
  return response;
}
