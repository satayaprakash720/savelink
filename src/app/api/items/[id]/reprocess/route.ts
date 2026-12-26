import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { reprocessItem } from "@/lib/processor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const item = await reprocessItem(user.id, id, { useCache: false });
    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error);
  }
}
