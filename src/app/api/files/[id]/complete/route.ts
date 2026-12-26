import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { kickFileIndexWorker } from "@/lib/file-index";
import { completeFileUpload } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const file = completeFileUpload(user.id, id);
    // Text extraction runs in the background; the upload response never waits
    // for it, and failures only mark the file as non-searchable.
    kickFileIndexWorker();
    return NextResponse.json({ file });
  } catch (error) {
    return errorResponse(error);
  }
}
