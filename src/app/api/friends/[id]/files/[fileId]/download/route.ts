import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { buildFileDownloadResponse } from "@/lib/file-response";
import { getFriendFileDownload } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; fileId: string }> };

/** Download endpoint for completed files shared read-only with accepted friends. */
export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id, fileId } = await context.params;
    const download = getFriendFileDownload(user.id, id, fileId);
    return buildFileDownloadResponse(request, download.path, download.file);
  } catch (error) {
    return errorResponse(error);
  }
}
