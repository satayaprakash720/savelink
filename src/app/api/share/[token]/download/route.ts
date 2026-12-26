import { AppError, errorResponse } from "@/lib/errors";
import { buildFileDownloadResponse } from "@/lib/file-response";
import { getSharedFileDownload } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * Public share download. Works without an account; supports HTTP Range so
 * download managers and browsers can resume interrupted transfers.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    const { token } = await context.params;
    const download = getSharedFileDownload(token);
    if (!download) {
      throw new AppError("This share link is invalid or the file has expired.", 404);
    }
    return buildFileDownloadResponse(request, download.path, download.file);
  } catch (error) {
    return errorResponse(error);
  }
}
