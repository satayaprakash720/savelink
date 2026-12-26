import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  createSession,
  createUser,
  sessionCookieName,
  sessionCookieOptions,
  signupSchema,
} from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { readJsonBody } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const input = signupSchema.parse(body);
    const user = await createUser(input);
    const { token } = createSession(user.id);
    const store = await cookies();
    store.set(sessionCookieName, token, sessionCookieOptions(request));
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
