// Storage abstraction: route handlers only talk to `storage`, so swapping the
// local disk for S3 (or anything else) means adding one driver here.
import { env } from '../env.js';
import { LocalStorage } from './local.js';
import { S3Storage } from './s3.js';

export interface StoredFile {
  /** Public URL clients use to fetch the file. */
  url: string;
  /** Driver-specific key used for deletion. */
  key: string;
}

export interface StorageDriver {
  /** Move a temporary upload into permanent storage. */
  putFromTempFile(tempPath: string, opts: { folder: string; filename: string; contentType: string }): Promise<StoredFile>;
  delete(key: string): Promise<void>;
  /** Derive the key from a URL this driver produced (or null if foreign). */
  keyFromUrl(url: string): string | null;
}

function createDriver(): StorageDriver {
  switch (env.storageDriver) {
    case 's3':
      return new S3Storage();
    case 'local':
    default:
      return new LocalStorage(env.uploadDir, '/uploads');
  }
}

export const storage = createDriver();

/** Best-effort removal of a previously stored file (e.g. a replaced avatar). */
export async function removeStoredUrl(url: string | null | undefined) {
  if (!url) return;
  const key = storage.keyFromUrl(url);
  if (key) await storage.delete(key).catch(() => {});
}
