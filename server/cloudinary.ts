import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { postgresClient } from './postgresClient.ts';

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

function getUploadBaseDir(): string {
  const isReadOnlyRoot = Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.cwd() === '/var/task',
  );
  return isReadOnlyRoot
    ? path.join(os.tmpdir(), 'aqila-uploads')
    : path.resolve(process.cwd(), '.data', 'uploads');
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    (process.env.CLOUDINARY_CLOUD_NAME ?? '').trim() &&
      (process.env.CLOUDINARY_API_KEY ?? '').trim() &&
      (process.env.CLOUDINARY_API_SECRET ?? '').trim(),
  );
}

export function getLocalUploadDir(): string {
  const dir = getUploadBaseDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function resolveSafeUploadPath(filename: string): string | null {
  const baseDir = getLocalUploadDir();
  const safeName = path.basename(filename);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export async function uploadStudentPhoto(params: {
  base64Data: string;
  mimeType: string;
}): Promise<{ url: string; storage: 'cloudinary' | 'postgres' | 'local' }> {
  const mime = params.mimeType.toLowerCase();
  const ext = ALLOWED_MIME[mime];
  if (!ext) {
    throw new Error('Format foto harus JPG, PNG, atau WebP.');
  }

  const stripped = params.base64Data.replace(/^data:image\/[a-z+]+;base64,/i, '');
  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    throw new Error('Ukuran foto maksimal 2 MB.');
  }

  if (isCloudinaryConfigured()) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME!.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY!.trim();
    const apiSecret = process.env.CLOUDINARY_API_SECRET!.trim();
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'kursus-aqila/peserta';

    const toSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');

    const form = new URLSearchParams();
    form.append('file', `data:${params.mimeType};base64,${stripped}`);
    form.append('folder', folder);
    form.append('timestamp', String(timestamp));
    form.append('api_key', apiKey);
    form.append('signature', signature);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gagal mengunggah foto ke Cloudinary (${res.status}): ${errText.slice(0, 160)}`);
    }
    const json = (await res.json()) as { secure_url?: string };
    if (!json.secure_url) {
      throw new Error('Cloudinary tidak mengembalikan URL gambar.');
    }
    return { url: json.secure_url, storage: 'cloudinary' };
  }

  const filename = `${crypto.randomUUID()}.${ext}`;

  if (postgresClient.isConfigured()) {
    try {
      await postgresClient.savePhoto(filename, mime, stripped);
      return { url: `/api/photos/${filename}`, storage: 'postgres' };
    } catch {
      // Fall back to local temp storage if Postgres write temporarily fails
    }
  }

  const dir = getLocalUploadDir();
  const target = path.resolve(dir, filename);
  if (!target.startsWith(dir + path.sep)) {
    throw new Error('Path upload tidak valid.');
  }
  await fs.promises.writeFile(target, buffer);
  return { url: `/api/photos/${filename}`, storage: 'local' };
}
