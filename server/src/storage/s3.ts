import type { StorageDriver, StoredFile } from './index.js';

/**
 * Placeholder S3 driver. To enable it:
 *   npm i @aws-sdk/client-s3 -w server
 * then implement the three methods with PutObjectCommand / DeleteObjectCommand
 * (stream the temp file as the Body, set ContentType, and return
 * `${S3_PUBLIC_URL}/${key}` as the url) and set STORAGE_DRIVER=s3 plus
 * S3_BUCKET, S3_REGION, S3_PUBLIC_URL and AWS credentials.
 */
export class S3Storage implements StorageDriver {
  constructor() {
    throw new Error('STORAGE_DRIVER=s3 is not implemented yet. See server/src/storage/s3.ts.');
  }

  async putFromTempFile(): Promise<StoredFile> {
    throw new Error('not implemented');
  }

  async delete(): Promise<void> {}

  keyFromUrl(): string | null {
    return null;
  }
}
