import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { driveDownload, driveUpload } from "./gdrive";

/**
 * Private object storage. Bytes are only ever streamed through authorised
 * server routes; no public or presigned URLs are generated.
 */
export interface Storage {
  /** Stores bytes under a logical path; returns the storage key to keep in the database. */
  put(key: string, body: Buffer, contentType: string, sha256: string): Promise<string>;
  get(key: string): Promise<Buffer>;
}

class S3Storage implements Storage {
  private client: S3Client;
  private bucket: string;
  constructor() {
    const accountId = process.env.R2_ACCOUNT_ID;
    const endpoint = process.env.S3_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : undefined);
    const bucket = process.env.R2_BUCKET;
    if (!endpoint || !bucket || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY)
      throw new Error("Object storage is not configured: set R2_ACCOUNT_ID (or S3_ENDPOINT), R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY");
    this.bucket = bucket;
    this.client = new S3Client({
      region: process.env.S3_REGION || "auto",
      endpoint,
      credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
    });
  }
  async put(key: string, body: Buffer, contentType: string, sha256: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket, Key: key, Body: body, ContentType: contentType,
        Metadata: { sha256 },
        // R2 encrypts at rest automatically; for AWS S3 this requests SSE.
        ...(process.env.S3_ENDPOINT?.includes("amazonaws.com") ? { ServerSideEncryption: "AES256" as const } : {}),
      }),
    );
    return key;
  }
  async get(key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!r.Body) throw new Error("Empty object");
    return Buffer.from(await r.Body.transformToByteArray());
  }
}

/** Development only. Stored outside /public so files are never web-served directly. */
class LocalStorage implements Storage {
  private root = resolve(process.env.LOCAL_STORAGE_DIR || "./storage-local");
  private path(key: string) {
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root)) throw new Error("Invalid storage key");
    return p;
  }
  async put(key: string, body: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body, { flag: "wx" }); // never overwrite: versions are immutable
    return key;
  }
  async get(key: string) {
    return readFile(this.path(key));
  }
}

class DriveStorage implements Storage {
  async put(key: string, body: Buffer, contentType: string, sha256: string) {
    return "gdrive:" + (await driveUpload(key, body, contentType, sha256));
  }
  async get(key: string) {
    return driveDownload(key.replace(/^gdrive:/, ""));
  }
}

/** Reads route by key prefix, so files stay readable if the driver is changed later. */
class RoutedStorage implements Storage {
  constructor(private writer: Storage, private drive = new DriveStorage()) {}
  put(key: string, body: Buffer, ct: string, sha: string) { return this.writer.put(key, body, ct, sha); }
  get(key: string) { return key.startsWith("gdrive:") ? this.drive.get(key) : this.writer.get(key); }
}

let instance: Storage | null = null;
export function storage(): Storage {
  if (!instance) {
    const driver = process.env.STORAGE_DRIVER ?? "gdrive";
    if (driver === "gdrive") instance = new DriveStorage();
    else if (driver === "local") {
      if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_STORAGE_IN_PRODUCTION !== "true")
        throw new Error("STORAGE_DRIVER=local is not permitted in production");
      instance = new LocalStorage();
    } else instance = new S3Storage();
    if (!(instance instanceof DriveStorage)) instance = new RoutedStorage(instance);
  }
  return instance;
}
