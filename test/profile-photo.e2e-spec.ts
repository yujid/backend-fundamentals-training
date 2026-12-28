import { randomBytes } from 'node:crypto';
import { expect } from '@jest/globals';
import sharp from 'sharp';
import { PhotoStorage } from '@/core/storage/photo-storage';
import { StorageCleanupJob } from '@/modules/users/entities/storage-cleanup-job.entity';
import { StorageCleanupService } from '@/modules/users/services/storage-cleanup.service';
import { secondsAgo } from './create-test-app';
import { profileApp } from './profile-fixture';

const png = (width = 64, height = 64) =>
  sharp({ create: { width, height, channels: 3, background: 'red' } })
    .png()
    .toBuffer();

async function start() {
  const api = await profileApp();
  const storage = api.app.get(PhotoStorage);
  const write = jest.spyOn(storage, 'write').mockResolvedValue(undefined);
  const remove = jest
    .spyOn(storage, 'delete')
    .mockResolvedValue({ status: 'found' });
  const jobs = api.db.getRepository(StorageCleanupJob);
  const worker = api.app.get(StorageCleanupService);

  function upload(
    bytes: Buffer,
    mime = 'image/png',
    extras = '',
    cookie = api.member,
  ) {
    const rawBody = Buffer.concat([
      Buffer.from(
        '--test\r\nContent-Disposition: form-data; name="file"; filename="private.jpg"\r\nContent-Type: ' +
          mime +
          '\r\n\r\n',
      ),
      bytes,
      Buffer.from('\r\n' + extras + '--test--\r\n'),
    ]);

    return api.request(api.path + '/photo', {
      method: 'PUT',
      rawBody,
      headers: { cookie, 'content-type': 'multipart/form-data; boundary=test' },
    });
  }

  const clear = () =>
    api.request(api.path + '/photo', {
      method: 'DELETE',
      headers: { cookie: api.member },
    });
  const profile = () =>
    api.users.findOneOrFail({
      where: { id: api.memberId },
      select: { id: true, photoKey: true, updatedAt: true },
    });

  return {
    ...api,
    storage,
    write,
    remove,
    jobs,
    worker,
    upload,
    clear,
    profile,
  };
}

it('normalizes images, queues old keys and treats an empty DELETE as a no-op', async () => {
  const {
    upload,
    clear,
    write,
    remove,
    profile,
    worker,
    jobs,
    memberId,
    admin,
  } = await start();
  const jpeg = await sharp(await png(2048, 512))
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const response = await upload(jpeg, 'image/jpeg');
  expect(response.status).toBe(200);
  expect(response.json()).toMatchObject({
    photoUrl: 'https://api.example.test/users/' + memberId + '/photo',
  });
  const [first, webp] = write.mock.calls[0];
  expect(first).toMatch(/^[a-f0-9]{32}$/);
  expect(response.text).not.toContain(first);
  expect((await profile()).photoKey).toBe(first);
  const metadata = await sharp(webp).metadata();
  expect(metadata).toMatchObject({ format: 'webp', width: 256, height: 1024 });
  expect(metadata.exif).toBeUndefined();
  expect(metadata.icc).toBeUndefined();

  const replacement = await sharp(await png())
    .webp()
    .toBuffer();
  expect((await upload(replacement, 'image/webp', '', admin)).status).toBe(200);
  const [second, image] = write.mock.calls[1];
  expect((await sharp(image).metadata()).width).toBe(64);
  expect(second).not.toBe(first);
  expect(await jobs.findOneByOrFail({ objectKey: first })).toMatchObject({
    status: 'queued',
    reason: 'photo_replaced',
  });

  expect((await clear()).status).toBe(204);
  const empty = await profile();
  expect(empty.photoKey).toBeNull();
  expect((await clear()).status).toBe(204);
  expect(await profile()).toEqual(empty);
  expect(await jobs.findOneByOrFail({ objectKey: second })).toMatchObject({
    reason: 'photo_cleared',
  });
  expect(remove).not.toHaveBeenCalled();

  remove.mockResolvedValueOnce({ status: 'not_found' });
  await worker.processDue();
  expect(await jobs.countBy({ status: 'succeeded' })).toBe(2);
  expect(remove).toHaveBeenCalledTimes(2);
});

it('rejects invalid files and multipart shapes before writing to storage', async () => {
  const { upload, write, request, path, member } = await start();
  const frameSize = 64 * 64 * 3;
  const animation = await sharp(
    Buffer.concat([Buffer.alloc(frameSize), Buffer.alloc(frameSize, 255)]),
    { raw: { width: 64, height: 128, channels: 3, pageHeight: 64 } },
  )
    .webp({ delay: [100, 100] })
    .toBuffer();

  expect((await upload(animation, 'image/webp')).status).toBe(400);
  const image = await png();
  expect((await upload(image, 'image/jpeg')).status).toBe(415);
  expect((await upload(Buffer.from('GIF89a'), 'image/gif')).status).toBe(415);
  expect((await upload(image.subarray(0, 32))).status).toBe(400);
  expect((await upload(await png(63, 64))).status).toBe(400);
  expect((await upload(await png(4097, 64))).status).toBe(400);
  expect((await upload(Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  expect(
    (
      await upload(
        image,
        'image/png',
        '--test\r\nContent-Disposition: form-data; name="other"\r\n\r\n1\r\n',
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await upload(
        image,
        'image/png',
        '--test\r\nContent-Disposition: form-data; name="file"; filename="extra"\r\n\r\ntext\r\n',
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await request(path + '/photo', {
        method: 'DELETE',
        payload: {},
        headers: { cookie: member },
      })
    ).status,
  ).toBe(400);
  expect(write).not.toHaveBeenCalled();
});

it('preserves the old photo when storage fails and compensates a rolled-back replacement', async () => {
  const { upload, write, remove, profile, worker, users, memberId, admin } =
    await start();
  const bytes = await png();
  await users.update(memberId, { photoKey: 'prior' });
  const original = await profile();
  write.mockRejectedValueOnce(new Error('offline'));
  expect((await upload(bytes)).status).toBe(503);
  expect(await profile()).toEqual(original);

  jest
    .spyOn(worker, 'enqueue')
    .mockRejectedValueOnce(Object.assign(new Error(), { code: 'ECONNRESET' }));
  expect((await upload(bytes)).status).toBe(503);
  expect(await profile()).toEqual(original);
  expect(remove).toHaveBeenCalledWith(write.mock.calls[1][0]);

  await users.update(memberId, { status: 'pending' });
  expect((await upload(bytes, 'image/png', '', admin)).status).toBe(409);
  expect(write).toHaveBeenCalledTimes(2);
});

it('queues only unreferenced uploads and stops retrying after five failures', async () => {
  const { worker, jobs, users, memberId, storage, remove } = await start();
  const referenced = randomBytes(16).toString('hex');
  const orphan = randomBytes(16).toString('hex');
  await users.update(memberId, { photoKey: referenced });
  jest
    .spyOn(storage, 'listBefore')
    .mockImplementation(async function* (cutoff) {
      expect(cutoff.getTime()).toBeLessThanOrEqual(secondsAgo(3600).getTime());
      yield Promise.resolve([referenced, orphan]);
    });
  await worker.findOrphans();
  await worker.findOrphans();
  expect(await jobs.count()).toBe(1);

  remove.mockResolvedValue({ status: 'unavailable' });
  for (let i = 1; i <= 5; i++) {
    await worker.processDue();
    const job = await jobs.findOneByOrFail({ objectKey: orphan });
    expect(job).toMatchObject({
      reason: 'orphan_upload',
      attempts: i,
      status: i === 5 ? 'failed' : 'queued',
    });
    if (i < 5)
      expect(job.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 55_000);
    await worker.processDue();
    expect(remove).toHaveBeenCalledTimes(i);
    await jobs.update(job.id, { nextAttemptAt: secondsAgo(1) });
  }

  await worker.processDue();
  expect(remove).toHaveBeenCalledTimes(5);
  expect(remove).not.toHaveBeenCalledWith(referenced);
});
