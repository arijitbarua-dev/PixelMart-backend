import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const PRIVATE_UPLOAD_DIR = path.resolve(process.cwd(), "private_uploads");

export const ALLOWED_FILE_TYPES = ["ZIP", "PDF", "FIG", "PSD", "SVG", "PPTX"];
export const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function validateProductFileMeta({ fileName, fileType, fileSizeBytes }) {
  const extFromName = fileName ? path.extname(fileName).replace(".", "").toUpperCase() : "";
  const normalizedType = String(fileType || extFromName).toUpperCase();

  if (!ALLOWED_FILE_TYPES.includes(normalizedType)) {
    return {
      valid: false,
      error: `Invalid file type. Allowed types: ${ALLOWED_FILE_TYPES.join(", ")}`,
    };
  }

  if (typeof fileSizeBytes !== "number" || fileSizeBytes <= 0 || fileSizeBytes > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: "File size must be between 1 byte and 500 MB",
    };
  }

  return { valid: true, fileType: normalizedType };
}

export async function savePrivateProductFile({ fileName, base64Data }) {
  await fs.mkdir(PRIVATE_UPLOAD_DIR, { recursive: true });
  const ext = path.extname(fileName || "").toLowerCase() || ".bin";
  const storageKey = `${crypto.randomUUID()}${ext}`;
  const filePath = path.join(PRIVATE_UPLOAD_DIR, storageKey);

  const buffer = Buffer.from(base64Data, "base64");
  await fs.writeFile(filePath, buffer);

  return {
    storageKey,
    bytesWritten: buffer.length,
  };
}

export function getPrivateFilePath(storageKey) {
  const safeKey = path.basename(storageKey);
  return path.join(PRIVATE_UPLOAD_DIR, safeKey);
}

