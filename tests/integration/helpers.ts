import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeAllDbs } from "@/lib/db";

export type TempDb = {
  dir: string;
  dbPath: string;
  cleanup: () => void;
};

/** Creates an isolated SQLite database for one integration test file. */
export function setupTempDb(): TempDb {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "linknest-test-"));
  const dbPath = path.join(dir, "test.db");
  process.env.DATABASE_PATH = dbPath;
  process.env.OPENAI_API_KEY = "";
  process.env.ALLOW_PRIVATE_URLS = "true";

  return {
    dir,
    dbPath,
    cleanup: () => {
      closeAllDbs();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function expectAppError(error: unknown, status: number, pattern?: RegExp): void {
  const candidate = error as {
    name?: string;
    status?: number;
    message?: string;
    issues?: Array<{ message?: string }>;
  };
  // Zod validation errors become 400 responses in the API layer.
  if (Array.isArray(candidate?.issues)) {
    const message = candidate.issues[0]?.message ?? "";
    if (status !== 400) {
      throw new Error(`Expected status ${status}, received validation error: ${message}`);
    }
    if (pattern && !pattern.test(message)) {
      throw new Error(`Expected message to match ${pattern}, received: ${message}`);
    }
    return;
  }
  if (candidate?.name !== "AppError") {
    throw new Error(`Expected AppError, received: ${String(error)}`);
  }
  if (candidate.status !== status) {
    throw new Error(`Expected status ${status}, received ${candidate.status}: ${candidate.message}`);
  }
  if (pattern && !pattern.test(candidate.message ?? "")) {
    throw new Error(`Expected message to match ${pattern}, received: ${candidate.message}`);
  }
}
