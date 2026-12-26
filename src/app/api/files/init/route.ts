import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { createFileRecord } from "@/lib/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const initSchema = z.object({
  name: z.string().trim().min(1, "Enter a file name to upload.").max(255),
  sizeBytes: z
    .number()
    .int("That file size is invalid.")
    .positive("That file is empty or its size is invalid."),
  mimeType: z.string().trim().max(150).nullable().optional(),
  // Stable per-upload key so retried init requests after a network drop reuse
  // the same reserved file instead of creating duplicates.
  clientKey: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,100}$/, "That upload request key is not valid.")
    .optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const input = initSchema.parse(await readJsonBody(request));
    const file = await createFileRecord(user.id, input);
    return NextResponse.json({ file }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
