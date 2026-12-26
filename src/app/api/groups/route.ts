import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { createGroup, listGroupsForUser } from "@/lib/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createGroupSchema = z.object({ name: z.string() });

export async function GET() {
  try {
    const user = await requireApiUser();
    return NextResponse.json({ groups: listGroupsForUser(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = createGroupSchema.parse(await readJsonBody(request));
    const group = createGroup(user.id, body.name);
    return NextResponse.json({ group }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
