import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";
import { writeFileChunkFromStream } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Receives one raw binary chunk as the request body and writes it at the
 * chunk's byte offset on disk. Chunks may arrive concurrently/out of order.
 */
export async function PUT(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const indexRaw = new URL(request.url).searchParams.get("index");
    const index = Number(indexRaw);
    if (indexRaw === null || !Number.isInteger(index) || index < 0) {
      throw new AppError("That chunk index is not valid.", 400);
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength && !Number.isFinite(Number(declaredLength))) {
      throw new AppError("Invalid chunk size.", 400);
    }

    const result = await writeFileChunkFromStream(user.id, id, index, request.body);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
