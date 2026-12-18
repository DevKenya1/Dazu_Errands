import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { FileStorage } from "../../application/ports/providers";

/**
 * Stores uploads on local disk under UPLOAD_DIR, in year-month folders.
 * On a container host this folder disappears on redeploy unless you mount a persistent volume.
 */
export class LocalDiskFileStorage implements FileStorage {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }

  async save(bytes: Buffer, extension: string): Promise<string> {
    const now = new Date();
    const rel = join(`${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`, `${randomUUID()}.${extension}`);
    const full = join(this.root, rel);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, bytes);
    return rel;
  }

  async read(path: string): Promise<Buffer> {
    const full = resolve(this.root, path);
    // Paths come from our own database, but never read outside the upload folder anyway.
    if (!full.startsWith(this.root + sep)) throw new Error("Path escapes the upload directory");
    return readFile(full);
  }
}

/** For tests: keeps files in memory. */
export class MemoryFileStorage implements FileStorage {
  readonly files = new Map<string, Buffer>();
  async save(bytes: Buffer, extension: string) {
    const path = `${randomUUID()}.${extension}`;
    this.files.set(path, bytes);
    return path;
  }
  async read(path: string) {
    const b = this.files.get(path);
    if (!b) throw new Error("File not found");
    return b;
  }
}
