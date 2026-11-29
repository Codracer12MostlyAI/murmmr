// Prisma needs a literal datasource provider, so we pick it from DATABASE_URL:
// SQLite for local dev (file:...), PostgreSQL in production (postgres://...).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const schemaPath = path.join(root, 'prisma', 'schema.prisma');

let url = process.env.DATABASE_URL;
if (!url) {
  const envFile = path.join(root, '.env');
  if (fs.existsSync(envFile)) {
    const line = fs.readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
    if (line) url = line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
  }
}

const provider = url && /^postgres(ql)?:\/\//.test(url) ? 'postgresql' : 'sqlite';
const schema = fs.readFileSync(schemaPath, 'utf8');
const next = schema.replace(/provider = "(sqlite|postgresql)"(\s*\n\s*url\s*=\s*env\("DATABASE_URL"\))/, `provider = "${provider}"$2`);
if (next !== schema) fs.writeFileSync(schemaPath, next);
console.log(`[db] using ${provider} datasource`);
