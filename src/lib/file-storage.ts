import path from "node:path";

/**
 * Directory where uploaded file bytes live. Node-only (the browser never needs
 * this); FILE_STORAGE_DIR is read at call time so tests can point it elsewhere.
 */
export function getFilesStorageDir(): string {
  const configured = process.env.FILE_STORAGE_DIR;
  if (!configured) return path.join(process.cwd(), "data", "files");
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}
