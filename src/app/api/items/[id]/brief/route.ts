import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { AppError, errorResponse } from "@/lib/errors";
import { getStoredItemForUser } from "@/lib/items";
import { generateRecap } from "@/lib/recap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

const briefSchema = z.object({
  length: z.enum(["short", "detailed"]).optional(),
});

/**
 * Creates an on-demand recap of a long video from its stored transcript.
 * Any viewer with access can use it (group members included); it is not
 * persisted, so it never changes the link's saved analysis.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const { length = "short" } = briefSchema.parse(await readJsonBody(request));

    const item = getStoredItemForUser(id, user.id);
    if (!item) throw new AppError("Link not found.", 404);
    const transcript = item.transcript?.trim();
    if (!transcript) {
      throw new AppError(
        "Add a transcript to this video first, then ask for a recap.",
        400,
      );
    }

    const recap = await generateRecap({
      title: item.title,
      creator: item.creator,
      kind: item.kind,
      description: item.description,
      transcript,
      transcriptEn: item.transcriptEn ?? null,
      language: item.language,
      length,
    });
    return NextResponse.json({ recap });
  } catch (error) {
    return errorResponse(error);
  }
}
