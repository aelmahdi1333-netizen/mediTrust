import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { required } from './db.js';

export const maxImageBytes = 6 * 1024 * 1024;
const maxInputPixels = 12_000_000;
const keyPattern = /^[a-f0-9-]{36}\/(?:PRESCRIPTION|LAB_REPORT)\/[a-f0-9]{64}\.jpg$/;

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export async function safeImage(bytes: unknown, contentType: string) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxImageBytes) {
    throw new BadRequestException('Select a JPG or PNG image up to 6 MB');
  }
  const format = contentType === 'image/png' ? 'png' : contentType === 'image/jpeg' ? 'jpeg' : undefined;
  if (!format) throw new BadRequestException('Image type is unsupported');
  try {
    const image = sharp(bytes, { limitInputPixels: maxInputPixels, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== format || (meta.pages ?? 1) > 1) throw new Error('Invalid image');
    return await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    throw new BadRequestException('Image could not be verified');
  }
}

export class PrivateImages {
  private readonly bucket = process.env.PRIVATE_S3_BUCKET;
  private readonly client = this.bucket ? new S3Client({ region: required('AWS_REGION') }) : undefined;
  private readonly root = resolve(process.env.PRIVATE_UPLOAD_DIR ?? '.private-uploads');

  constructor() {
    if (process.env.NODE_ENV === 'production' && !this.bucket) throw new Error('Private S3 storage is required');
  }

  async save(key: string, bytes: Buffer) {
    if (!keyPattern.test(key)) throw new Error('Invalid storage key');
    if (this.client) {
      try {
        await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes,
          ContentType: 'image/jpeg', IfNoneMatch: '*', ServerSideEncryption: 'aws:kms', SSEKMSKeyId: required('PRIVATE_S3_KMS_KEY') }));
      } catch (error) {
        if (!(error && typeof error === 'object' && 'name' in error && error.name === 'PreconditionFailed')) throw error;
      }
      return;
    }
    const file = resolve(this.root, key);
    const temporary = `${file}.${randomUUID()}.tmp`;
    await mkdir(dirname(file), { recursive: true });
    try {
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      try { await link(temporary, file); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
  }

  async read(key: string, digest: string) {
    if (!keyPattern.test(key)) throw new Error('Invalid storage key');
    const data = this.client
      ? Buffer.from(await (await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))).Body!.transformToByteArray())
      : await readFile(resolve(this.root, key));
    if (sha256(data) !== digest) throw new Error('Image integrity check failed');
    return data;
  }
}
