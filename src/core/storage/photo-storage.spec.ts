import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { LocalPhotoStorage, S3PhotoStorage } from './photo-storage';

it('streams local files, handles missing keys and stays within the photo directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'photos-'));
  const storage = new LocalPhotoStorage(directory);
  const bytes = Buffer.from([0, 1, 255]);

  try {
    await storage.write('profile.webp', bytes);
    const key = 'a'.repeat(32);
    await storage.write(key, bytes);

    const batches: string[][] = [];
    for await (const batch of storage.listBefore(new Date(Date.now() + 1000)))
      batches.push(batch);
    expect(batches).toEqual([[key]]);

    const photo = await storage.read('profile.webp');

    expect(photo.status).toBe('found');
    if (photo.status === 'found')
      expect(await buffer(photo.stream)).toEqual(bytes);

    await writeFile(join(directory, 'empty'), '');
    expect(await storage.read('empty')).toEqual({ status: 'unavailable' });
    expect(await storage.read('@/modules/outside')).toEqual({
      status: 'unavailable',
    });
    expect(await storage.delete('profile.webp')).toEqual({ status: 'found' });
    expect(await storage.read('profile.webp')).toEqual({ status: 'not_found' });
    expect(await storage.delete('profile.webp')).toEqual({
      status: 'not_found',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('streams the S3 body and checks whether the key exists before deletion', async () => {
  const client = new S3Client({});
  const storage = new S3PhotoStorage(client, 'photos');
  const stream = Readable.from([Buffer.from([1, 2])]);
  const send = jest
    .spyOn(client, 'send')
    .mockImplementation(() => ({ Body: stream }));

  const photo = await storage.read('object-key');

  expect(photo).toEqual({ status: 'found', stream });
  expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
  expect(send.mock.calls[0][0].input).toEqual({
    Bucket: 'photos',
    Key: 'object-key',
  });

  expect(await storage.delete('object-key')).toEqual({ status: 'found' });
  expect(send.mock.calls[1][0]).toBeInstanceOf(HeadObjectCommand);
  expect(send.mock.calls[2][0]).toBeInstanceOf(DeleteObjectCommand);
});

it('distinguishes missing S3 keys from failures without returning provider details', async () => {
  const client = new S3Client({});
  const storage = new S3PhotoStorage(client, 'photos');
  const send = jest.spyOn(client, 'send');

  send.mockImplementationOnce(() => {
    throw Object.assign(new Error(), { name: 'NoSuchKey' });
  });
  expect(await storage.read('missing')).toEqual({ status: 'not_found' });

  send.mockImplementationOnce(() => {
    throw Object.assign(new Error(), { name: 'NotFound' });
  });
  expect(await storage.delete('missing')).toEqual({ status: 'not_found' });
  expect(send).toHaveBeenCalledTimes(2);

  send.mockImplementation(() => {
    throw new Error('private storage details');
  });
  expect(await storage.read('key')).toEqual({ status: 'unavailable' });
  expect(await storage.delete('key')).toEqual({ status: 'unavailable' });
});
