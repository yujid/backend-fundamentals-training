import { once } from 'node:events';
import { constants } from 'node:fs';
import {
  mkdir,
  opendir,
  open,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { isNativeError } from 'node:util/types';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

// Only uploads created by this application are eligible for orphan cleanup.
const uploadKey = /^[0-9a-f]{32}$/;

type StorageError = { status: 'not_found' | 'unavailable' };
type PhotoResult = { status: 'found'; stream: Readable } | StorageError;
type DeleteResult = { status: 'found' } | StorageError;

export abstract class PhotoStorage {
  abstract write(key: string, bytes: Buffer): Promise<void>;
  abstract listBefore(date: Date): AsyncIterable<string[]>;
  abstract read(key: string): Promise<PhotoResult>;
  abstract delete(key: string): Promise<DeleteResult>;
}

function failure(error: unknown): StorageError {
  const missing =
    isNativeError(error) &&
    (('code' in error && error.code === 'ENOENT') ||
      error.name === 'NoSuchKey' ||
      error.name === 'NotFound');

  return { status: missing ? 'not_found' : 'unavailable' };
}

async function openPhoto(stream: Readable): Promise<PhotoResult> {
  // Detect read failures before sending the HTTP headers.
  if (!stream.readableLength) await once(stream, 'readable');

  if (!stream.readableLength) {
    stream.destroy();
    return { status: 'unavailable' };
  }

  return { status: 'found', stream };
}

export class LocalPhotoStorage implements PhotoStorage {
  constructor(private readonly directory: string) {}

  async write(key: string, bytes: Buffer) {
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.path(key), bytes, { flag: 'wx' });
  }

  async *listBefore(date: Date) {
    await mkdir(this.directory, { recursive: true });
    const directory = await opendir(this.directory);
    let keys: string[] = [];

    for await (const entry of directory) {
      if (!entry.isFile() || !uploadKey.test(entry.name)) continue;

      const file = await stat(this.path(entry.name));
      if (file.mtime < date) keys.push(entry.name);

      if (keys.length === 1000) {
        yield keys;
        keys = [];
      }
    }

    if (keys.length) yield keys;
  }

  private path(key: string) {
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(key))
      throw new Error('Invalid photo key');

    return join(this.directory, key);
  }

  async read(key: string): Promise<PhotoResult> {
    try {
      const file = await open(
        this.path(key),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );

      return await openPhoto(file.createReadStream());
    } catch (error) {
      return failure(error);
    }
  }

  async delete(key: string): Promise<DeleteResult> {
    try {
      await unlink(this.path(key));

      return { status: 'found' };
    } catch (error) {
      return failure(error);
    }
  }
}

export class S3PhotoStorage implements PhotoStorage {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  async write(key: string, bytes: Buffer) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentType: 'image/webp',
      }),
    );
  }

  async *listBefore(date: Date) {
    const pages = paginateListObjectsV2(
      { client: this.client },
      { Bucket: this.bucket },
    );

    for await (const page of pages) {
      const keys: string[] = [];
      for (const { Key, LastModified } of page.Contents ?? []) {
        if (Key && uploadKey.test(Key) && LastModified && LastModified < date)
          keys.push(Key);
      }

      if (keys.length) yield keys;
    }
  }

  async read(key: string): Promise<PhotoResult> {
    try {
      const { Body } = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );

      if (!(Body instanceof Readable)) return { status: 'unavailable' };

      return await openPhoto(Body);
    } catch (error) {
      return failure(error);
    }
  }

  async delete(key: string): Promise<DeleteResult> {
    const object = { Bucket: this.bucket, Key: key };

    try {
      // S3 acknowledges DELETE even for a missing object.
      await this.client.send(new HeadObjectCommand(object));
      await this.client.send(new DeleteObjectCommand(object));

      return { status: 'found' };
    } catch (error) {
      return failure(error);
    }
  }
}
