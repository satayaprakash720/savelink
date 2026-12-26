import { NextResponse } from "next/server";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { aiTranscribe, isAiConfigured } from "@/lib/ai";
import { AppError, errorResponse } from "@/lib/errors";
import { getStoredItemForUser } from "@/lib/items";
import { addTranscript } from "@/lib/processor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // OpenAI's per-file transcription limit
const ALLOWED_AUDIO_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/mpeg",
]);
const ALLOWED_AUDIO_EXT = /\.(mp3|mp4|m4a|wav|webm|mpeg|mpga|mov)$/i;

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;

    // Check access before doing any expensive work.
    const existing = getStoredItemForUser(id, user.id);
    if (!existing) throw new AppError("Link not found.", 404);
    if (!existing.canEdit) {
      throw new AppError("You don't have permission to update this link.", 403);
    }

    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      if (!isAiConfigured()) {
        throw new AppError(
          "Audio transcription isn't set up yet. Paste a transcript instead, or ask the site owner to add an AI key.",
          503,
          "TRANSCRIPTION_NOT_CONFIGURED",
        );
      }
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        throw new AppError("The audio upload could not be read. Please try a smaller file.", 400);
      }
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) {
        throw new AppError("Choose an audio or video file to transcribe.", 400);
      }
      if (file.size > MAX_AUDIO_BYTES) {
        throw new AppError("That file is larger than 25 MB. Please upload a shorter clip or paste the transcript.", 413);
      }
      const type = (file.type || "").toLowerCase();
      if (!ALLOWED_AUDIO_TYPES.has(type) && !ALLOWED_AUDIO_EXT.test(file.name || "")) {
        throw new AppError("Please upload an MP3, M4A, WAV, WebM or MP4 file.", 415);
      }

      let transcript: string;
      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        transcript = await aiTranscribe(buffer, file.name || "audio.mp3", type || "audio/mpeg");
      } catch (error) {
        console.error("[transcript] Transcription failed:", (error as Error).message);
        throw new AppError(
          "We couldn't transcribe that file. Please check it contains clear speech and try again, or paste the transcript instead.",
          502,
        );
      }
      const item = await addTranscript(user.id, id, transcript, "audio");
      return NextResponse.json({ item });
    }

    const body = (await readJsonBody(request)) as { transcript?: unknown };
    if (typeof body.transcript !== "string") {
      throw new AppError("Paste the transcript text to continue.", 400);
    }
    const item = await addTranscript(user.id, id, body.transcript, "manual");
    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error);
  }
}
