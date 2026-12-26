import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { createShareTokenForFile } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const shareToken = createShareTokenForFile(user.id, id);
    return NextResponse.json({
      shareToken,
      sharePath: `/share/${shareToken}`,
      downloadPath: `/api/share/${shareToken}/download`,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
