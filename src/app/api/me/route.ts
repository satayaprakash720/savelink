import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns the signed-in user; used by the SaveLink browser extension too. */
export async function GET() {
  try {
    const user = await requireApiUser();
    return NextResponse.json({ user });
  } catch (error) {
    return errorResponse(error);
  }
}
