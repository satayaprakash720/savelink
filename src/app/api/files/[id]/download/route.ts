import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { buildFileDownloadResponse } from "@/lib/file-response";
import { getOwnerFileDownload } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const download = getOwnerFileDownload(user.id, id);
    return buildFileDownloadResponse(request, download.path, download.file);
  } catch (error) {
    return errorResponse(error);
  }
}
