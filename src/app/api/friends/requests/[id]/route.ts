import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  listFriendsOverview,
} from "@/lib/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const requestActionSchema = z.object({
  action: z.enum(["accept", "decline"]),
});

/** Accepts or declines an incoming request from the user in `[id]`. */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = requestActionSchema.parse(await readJsonBody(request));
    if (body.action === "accept") {
      acceptFriendRequest(user.id, id);
    } else {
      declineFriendRequest(user.id, id);
    }
    return NextResponse.json({ ok: true, overview: listFriendsOverview(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Cancels the viewer's own outgoing request to the user in `[id]`. */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    cancelFriendRequest(user.id, id);
    return NextResponse.json({ ok: true, overview: listFriendsOverview(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
