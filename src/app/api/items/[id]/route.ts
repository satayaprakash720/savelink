import { NextResponse } from "next/server";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";
import {
  deleteItemForUser,
  getItemForUser,
  itemUpdateSchema,
  updateItemForUser,
} from "@/lib/items";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const item = getItemForUser(id, user.id);
    if (!item) throw new AppError("Link not found.", 404);
    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const patch = itemUpdateSchema.parse(await readJsonBody(request));
    const item = updateItemForUser(id, user.id, patch);
    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteItemForUser(id, user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
