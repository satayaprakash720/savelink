import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  deleteSession,
  sessionCookieName,
  sessionCookieOptions,
} from "@/lib/auth";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const store = await cookies();
    deleteSession(store.get(sessionCookieName)?.value);
    store.set(sessionCookieName, "", { ...sessionCookieOptions(request), maxAge: 0 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
