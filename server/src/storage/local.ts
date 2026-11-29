import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { StorageDriver, StoredFile } from './index.js';

export class LocalStorage implements StorageDriver {
  constructor(
    private root: string,
    private publicPrefix: string,
  ) {}

  async putFromTempFile(tempPath: string, opts: { folder: string; filename: string }): Promise<StoredFile> {
    const ext = path.extname(opts.filename).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
    const key = `${opts.folder}/${crypto.randomUUID()}${ext}`;
    const dest = path.join(this.root, key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    try {
      await fs.rename(tempPath, dest);
    } catch {
      // Different filesystem: fall back to copy + delete.
      await fs.copyFile(tempPath, dest);
      await fs.unlink(tempPath).catch(() => {});
    }
    return { key, url: `${this.publicPrefix}/${key}` };
  }

  async delete(key: string) {
    const target = path.join(this.root, key);
    if (!target.startsWith(this.root)) return;
    await fs.unlink(target).catch(() => {});
  }

  keyFromUrl(url: string) {
    return url.startsWith(`${this.publicPrefix}/`) ? url.slice(this.publicPrefix.length + 1) : null;
  }
}
