import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";
import {
  deleteGroup,
  getGroupForUser,
  getGroupMembersForUser,
  renameGroup,
} from "@/lib/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const renameSchema = z.object({ name: z.string().min(1, "Enter a group name.") });

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const group = getGroupForUser(id, user.id);
    const members = getGroupMembersForUser(id, user.id);
    if (!group || !members) throw new AppError("Group not found.", 404);
    return NextResponse.json({ group, members });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const input = renameSchema.parse(await readJsonBody(request));
    const group = renameGroup(id, user.id, input.name);
    return NextResponse.json({ group });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteGroup(id, user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
