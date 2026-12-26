import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  authenticateUser,
  createSession,
  loginSchema,
  sessionCookieName,
  sessionCookieOptions,
} from "@/lib/auth";
import { readJsonBody } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJsonBody(request);
    const input = loginSchema.parse(body);
    const identifier = input.identifier ?? input.username ?? input.email ?? "";
    const user = await authenticateUser(identifier, input.password);
    if (!user) {
      throw new AppError("Email or password is incorrect. Please try again.", 401);
    }
    const { token } = createSession(user.id);
    const store = await cookies();
    store.set(sessionCookieName, token, sessionCookieOptions(request));
    return NextResponse.json({ user });
  } catch (error) {
    return errorResponse(error);
  }
}
