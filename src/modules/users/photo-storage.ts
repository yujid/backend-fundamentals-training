import { once } from 'node:events';
import { constants } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { isNativeError } from 'node:util/types';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

type StorageError = { status: 'not_found' | 'unavailable' };
type PhotoResult = { status: 'found'; stream: Readable } | StorageError;
type DeleteResult = { status: 'found' } | StorageError;

export abstract class PhotoStorage {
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
