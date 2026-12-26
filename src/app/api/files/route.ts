import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { listFilesForUser } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireApiUser();
    return NextResponse.json({ files: listFilesForUser(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
