import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { regenerateInviteCode } from "@/lib/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const group = regenerateInviteCode(id, user.id);
    return NextResponse.json({ group });
  } catch (error) {
    return errorResponse(error);
  }
}
