import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { saveLink } from "@/lib/processor";
import { searchItems } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const saveLinkSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "Paste a link to save.")
    .max(4096, "That link is too long to save."),
  groupId: z.string().uuid("That group is not valid.").nullable().optional(),
  note: z
    .string()
    .trim()
    .max(2000, "Your note must be 2000 characters or fewer.")
    .nullable()
    .optional(),
  title: z
    .string()
    .trim()
    .max(200, "The title must be 200 characters or fewer.")
    .nullable()
    .optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Tags cannot be empty.")
        .max(40, "Each tag must be 40 characters or fewer."),
    )
    .max(12, "You can add up to 12 tags.")
    .nullable()
    .optional(),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const params = new URL(request.url).searchParams;
    const q = params.get("q") ?? "";
    const personal = params.get("personal") === "true";
    const groupId = params.get("groupId") || undefined;
    const platform = params.get("platform") || undefined;
    const kind = params.get("kind") || undefined;
    const tag = params.get("tag") || undefined;
    const rawLimit = Number(params.get("limit") ?? "100");
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 100;

    const result = await searchItems(user.id, {
      q,
      groupId: personal ? undefined : groupId,
      personal,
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

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const input = saveLinkSchema.parse(await readJsonBody(request));
    const result = await saveLink({
      userId: user.id,
      rawUrl: input.url,
      groupId: input.groupId ?? null,
      note: input.note ?? null,
      title: input.title ?? null,
      tags: input.tags ?? null,
    });
    return NextResponse.json(result, { status: result.alreadyExists ? 200 : 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
