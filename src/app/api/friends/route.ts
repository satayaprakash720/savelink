import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { listFriendsOverview, sendFriendRequest } from "@/lib/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createRequestSchema = z.object({ username: z.string() });

export async function GET() {
  try {
    const user = await requireApiUser();
    return NextResponse.json(listFriendsOverview(user.id));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = createRequestSchema.parse(await readJsonBody(request));
    const friendRequest = sendFriendRequest(user.id, body.username);
    return NextResponse.json(
      { request: friendRequest, overview: listFriendsOverview(user.id) },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
