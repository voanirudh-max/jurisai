import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, open, readFile, realpath, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;

export const EVIDENCE_MIME_TYPES = [
  "application/pdf",
  "text/plain",
  "text/csv",
  "image/png",
  "image/jpeg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

export type EvidenceMimeType = (typeof EVIDENCE_MIME_TYPES)[number];

export interface EvidenceStorageDriver {
  put(storageKey: string, bytes: Buffer, mimeType: EvidenceMimeType, overwrite?: boolean): Promise<void>;
  get(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const STORAGE_KEY = new RegExp(`^${UUID}/${UUID}/${UUID}$`);

export function makeEvidenceStorageKey(organizationId: string, evidenceId: string, fileId: string) {
  const key = `${organizationId}/${evidenceId}/${fileId}`;
  if (!STORAGE_KEY.test(key)) throw new Error("invalid_storage_key");
  return key;
}

export function validateEvidenceFile(fileName: string, mimeType: string, bytes: Buffer) {
  const normalizedName = fileName.normalize("NFC").trim();
  if (!normalizedName || normalizedName.length > 200 || normalizedName === "." || normalizedName === ".." ||
      basename(normalizedName) !== normalizedName || /[\\/\u0000-\u001f\u007f]/.test(normalizedName)) {
    throw new Error("invalid_file_name");
  }
  if (!(EVIDENCE_MIME_TYPES as readonly string[]).includes(mimeType)) throw new Error("unsupported_file_type");
  const extension = normalizedName.split(".").at(-1)?.toLowerCase();
  const matchingExtensions: Record<string, string[]> = {
    "application/pdf": ["pdf"], "text/plain": ["txt"], "text/csv": ["csv"],
    "image/png": ["png"], "image/jpeg": ["jpg", "jpeg"],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  };
  if (!extension || !matchingExtensions[mimeType]?.includes(extension)) throw new Error("file_extension_mime_mismatch");
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_EVIDENCE_FILE_BYTES) throw new Error("invalid_file_size");

  const signatureMatches = mimeType === "application/pdf" ? bytes.subarray(0, 5).toString("ascii") === "%PDF-"
    : mimeType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeType === "image/jpeg" ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
          : !bytes.includes(0) && isUtf8(bytes);
  if (!signatureMatches) throw new Error("file_content_type_mismatch");
  return { fileName: normalizedName, mimeType: mimeType as EvidenceMimeType, byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function isUtf8(bytes: Buffer) {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export class LocalEvidenceStorageDriver implements EvidenceStorageDriver {
  private readonly root: string;

  constructor(root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../.data/evidence")) {
    this.root = resolve(root);
    if (!isAbsolute(this.root)) throw new Error("evidence_storage_root_must_be_absolute");
  }

  private async pathFor(storageKey: string) {
    if (!STORAGE_KEY.test(storageKey)) throw new Error("invalid_storage_key");
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const root = await realpath(this.root);
    await chmod(root, 0o700);
    let current = root;
    for (const segment of storageKey.split("/").slice(0, 2)) {
      current = resolve(current, segment);
      await mkdir(current, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
      const info = await lstat(current);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("invalid_storage_path");
      await chmod(current, 0o700);
    }
    const target = resolve(root, ...storageKey.split("/"));
    const rel = relative(root, target);
    if (!rel || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) throw new Error("invalid_storage_path");
    return { root, target, parent: dirname(target) };
  }

  async put(storageKey: string, bytes: Buffer, _mimeType: EvidenceMimeType, overwrite = false) {
    const paths = await this.pathFor(storageKey);
    await mkdir(paths.parent, { recursive: true, mode: 0o700 });
    const actualParent = await realpath(paths.parent);
    const parentRelative = relative(paths.root, actualParent);
    if (parentRelative.startsWith(`..${sep}`) || parentRelative === ".." || isAbsolute(parentRelative)) throw new Error("invalid_storage_path");
    if (overwrite) {
      try {
        const current = await lstat(paths.target);
        if (!current.isFile() || current.isSymbolicLink()) throw new Error("invalid_storage_target");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const handle = await open(paths.target, "w", 0o600);
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
      return;
    }
    const handle = await open(paths.target, "wx", 0o600);
    try {
      await handle.writeFile(bytes);
    } finally {
      await handle.close();
    }
  }

  async get(storageKey: string) {
    const paths = await this.pathFor(storageKey);
    const actualParent = await realpath(paths.parent);
    if (relative(paths.root, actualParent).startsWith(`..${sep}`)) throw new Error("invalid_storage_path");
    const file = await lstat(paths.target);
    if (!file.isFile() || file.isSymbolicLink() || file.size > MAX_EVIDENCE_FILE_BYTES) throw new Error("invalid_storage_target");
    return readFile(paths.target);
  }

  async delete(storageKey: string) {
    const paths = await this.pathFor(storageKey);
    const actualParent = await realpath(paths.parent);
    if (relative(paths.root, actualParent).startsWith(`..${sep}`)) throw new Error("invalid_storage_path");
    const file = await lstat(paths.target);
    if (!file.isFile() || file.isSymbolicLink()) throw new Error("invalid_storage_target");
    await unlink(paths.target);
  }

}

export interface S3CompatibleObjectClient {
  putObject(input: { Bucket: string; Key: string; Body: Buffer; ContentType: string; ContentLength: number }): Promise<unknown>;
  getObject(input: { Bucket: string; Key: string }): Promise<{ Body?: Buffer | Uint8Array | AsyncIterable<Uint8Array> }>;
  deleteObject(input: { Bucket: string; Key: string }): Promise<unknown>;
}

/** Adapter for S3-compatible clients; inject a private bucket client at deployment time. */
export class S3CompatibleEvidenceStorageDriver implements EvidenceStorageDriver {
  constructor(private readonly client: S3CompatibleObjectClient, private readonly bucket: string) {
    if (!bucket.trim()) throw new Error("evidence_bucket_required");
  }

  async put(storageKey: string, bytes: Buffer, mimeType: EvidenceMimeType) {
    if (!STORAGE_KEY.test(storageKey)) throw new Error("invalid_storage_key");
    await this.client.putObject({ Bucket: this.bucket, Key: storageKey, Body: bytes, ContentType: mimeType, ContentLength: bytes.length });
  }

  async get(storageKey: string) {
    if (!STORAGE_KEY.test(storageKey)) throw new Error("invalid_storage_key");
    const response = await this.client.getObject({ Bucket: this.bucket, Key: storageKey });
    if (!response.Body) throw new Error("storage_object_missing");
    if (Buffer.isBuffer(response.Body)) return response.Body;
    if (response.Body instanceof Uint8Array) return Buffer.from(response.Body);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.Body) {
      size += chunk.byteLength;
      if (size > MAX_EVIDENCE_FILE_BYTES) throw new Error("storage_object_too_large");
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async delete(storageKey: string) {
    if (!STORAGE_KEY.test(storageKey)) throw new Error("invalid_storage_key");
    await this.client.deleteObject({ Bucket: this.bucket, Key: storageKey });
  }
}

export const evidenceStorage: EvidenceStorageDriver = new LocalEvidenceStorageDriver(
  process.env.EVIDENCE_STORAGE_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../../.data/evidence"),
);
