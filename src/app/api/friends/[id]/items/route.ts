import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { searchItems } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Read-only search/browse of an accepted friend's personal library. Group
 * libraries are never included; non-friends receive a 404 from searchItems.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const params = new URL(request.url).searchParams;
    const q = params.get("q") ?? "";
    const platform = params.get("platform") || undefined;
    const kind = params.get("kind") || undefined;
    const tag = params.get("tag") || undefined;
    const rawLimit = Number(params.get("limit") ?? "100");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
      : 100;

    const result = await searchItems(user.id, {
      friendId: id,
      q,
      platform,
      kind,
      tag,
      limit,
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
