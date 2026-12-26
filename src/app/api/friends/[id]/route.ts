import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { listFriendsOverview, removeFriend } from "@/lib/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** Removes an accepted friend from either side. */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    removeFriend(user.id, id);
    return NextResponse.json({ ok: true, overview: listFriendsOverview(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
