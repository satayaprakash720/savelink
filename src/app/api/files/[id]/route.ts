import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";
import {
  deleteFileForUser,
  getFileWithChunksForUser,
} from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const result = getFileWithChunksForUser(id, user.id);
    if (!result) throw new AppError("File not found.", 404);
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const incompleteOnly = new URL(request.url).searchParams.get("incompleteOnly") === "1";
    deleteFileForUser(user.id, id, { incompleteOnly });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
