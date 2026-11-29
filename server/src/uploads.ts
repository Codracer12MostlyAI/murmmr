import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import multer from 'multer';
import { formatBytes } from '../../shared/constants.js';
import { env } from './env.js';
import { HttpError, badRequest } from './http.js';

const tmpDir = path.join(env.uploadDir, '.tmp');
fs.mkdirSync(tmpDir, { recursive: true });

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

interface UploadOptions {
  field: string;
  maxBytes: number;
  maxFiles?: number;
  imagesOnly?: boolean;
  /** Extra info for the upsell popup when the limit is hit. */
  tier?: string;
}

/**
 * Run multer for one request with a limit decided at request time (it depends
 * on the user's tier and the server's boost level). Oversized files fail with
 * UPLOAD_TOO_LARGE, which the client turns into an upsell.
 */
export function receiveFiles(req: Request, res: Response, opts: UploadOptions): Promise<Express.Multer.File[]> {
  const upload = multer({
    dest: tmpDir,
    limits: { fileSize: opts.maxBytes, files: opts.maxFiles ?? 1 },
    fileFilter: (_req, file, cb) => {
      if (opts.imagesOnly && !IMAGE_TYPES.includes(file.mimetype)) return cb(badRequest('Only PNG, JPEG, GIF or WebP images are allowed'));
      cb(null, true);
    },
  }).array(opts.field, opts.maxFiles ?? 1);

  return new Promise((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return reject(
            new HttpError(413, `Files can be up to ${formatBytes(opts.maxBytes)} here`, 'UPLOAD_TOO_LARGE', {
              limit: opts.maxBytes,
              tier: opts.tier,
            }),
          );
        }
        if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return reject(badRequest('Too many files'));
        return reject(badRequest(err.message));
      }
      if (err) return reject(err);
      resolve((req.files as Express.Multer.File[] | undefined) ?? []);
    });
  });
}

export function discardFiles(files: Express.Multer.File[] | undefined) {
  for (const f of files ?? []) fs.promises.unlink(f.path).catch(() => {});
}

/** Read width/height from PNG, GIF, JPEG or WebP headers without an image library. */
export function imageSize(filePath: string): { width: number; height: number } | null {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const b = buf.subarray(0, n);
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = b.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        const bits = b.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length - 9) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        const len = b.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch {
    /* not an image we understand */
  }
  return null;
}

/** Strip path components and control characters from a client-supplied filename. */
export function safeFilename(name: string) {
  return path.basename(name).replace(/[\u0000-\u001f"\\/]/g, '_').slice(0, 120) || 'file';
}
