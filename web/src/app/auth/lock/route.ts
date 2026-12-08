import { NextResponse } from "next/server";
import { clearBrowserSession, isLocalRequest, rejectOrigin } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return rejectOrigin();
  return clearBrowserSession(NextResponse.json({ locked: true }), request);
}
