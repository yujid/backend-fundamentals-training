import { randomUUID } from 'node:crypto';
import { expect } from '@jest/globals';
import { UsersService } from '@/modules/users/services/users.service';
import { otp, secondsAgo, wrongCode } from './create-test-app';
import { profileApp } from './profile-fixture';
import { bootstrapId } from './rbac-fixture';

const address = { newEmail: '  Member+New@Example.test ' };

it('accepts a correct fifth OTP only with the same user and keeps the existing session', async () => {
  const { email, mailbox, memberId, admin, member, request, path, changes } =
    await profileApp();
  const result = await email(address);
  expect(result.status).toBe(202);
  expect(result.json()).toEqual({
    confirmationRequired: true,
    method: 'otp',
    challengeId: expect.any(String),
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  });
  expect(mailbox[0].to).toBe('member+new@example.test');
  const { challengeId } = result.json<{ challengeId: string }>();
  const code = otp(mailbox[0]);
  const confirm = { challengeId, code };
  expect((await email(confirm, '/confirm', '')).status).toBe(401);
  expect((await email(confirm, '/confirm', admin)).status).toBe(403);
  expect((await email(confirm, '/confirm', admin, bootstrapId)).status).toBe(
    400,
  );
  for (let i = 0; i < 4; i++)
    expect(
      (await email({ challengeId, code: wrongCode(code) }, '/confirm')).status,
    ).toBe(400);

  const changed = await email(confirm, '/confirm');
  expect(changed.status).toBe(200);
  expect(changed.cookies).toEqual([]);
  expect(changed.json()).toMatchObject({
    email: 'member+new@example.test',
    id: memberId,
  });
  expect(
    (
      await request(path, { method: 'GET', headers: { cookie: member } })
    ).json(),
  ).toEqual(changed.json());
  expect((await email(confirm, '/confirm')).status).toBe(400);
  expect(await changes.findOneByOrFail({ id: challengeId })).toMatchObject({
    consumedReason: 'confirmed',
    attempts: 4,
  });
});

it('rejects invalid variants, expires without spending attempts and exhausts on the fifth wrong code', async () => {
  const { email, mailbox, changes } = await profileApp();
  expect((await email({ newEmail: 'member@example.test' })).status).toBe(409);
  expect((await email({ newEmail: 'ADMIN@example.test' })).status).toBe(409);
  expect((await email({ ...address, method: 'otp' })).status).toBe(400);
  expect((await email({ newEmail: null })).status).toBe(400);

  const { challengeId } = (await email(address)).json<{
    challengeId: string;
  }>();
  const code = otp(mailbox[0]);
  const confirm = (value: string) =>
    email({ challengeId, code: value }, '/confirm');
  expect(
    (await email({ challengeId, code, token: 'bad' }, '/confirm')).status,
  ).toBe(400);
  expect((await confirm('12345')).status).toBe(400);

  await changes.update(challengeId, { lastSentAt: secondsAgo(601) });
  expect((await confirm(code)).status).toBe(400);
  expect((await changes.findOneByOrFail({ id: challengeId })).attempts).toBe(0);
  expect((await email({ challengeId }, '/resend')).status).toBe(202);

  const wrong = wrongCode(otp(mailbox[1]));
  for (let i = 0; i < 5; i++) expect((await confirm(wrong)).status).toBe(400);
  expect((await confirm(otp(mailbox[1]))).status).toBe(429);
  expect((await email({ challengeId }, '/resend')).status).toBe(429);
});

it('commits before SMTP, rotates the secret on resend and limits deliveries to five per hour', async () => {
  const { sendMail, mailbox, email, changes } = await profileApp();
  sendMail.mockRejectedValueOnce(new Error('smtp failed'));
  const failed = await email(address);
  expect(failed.status).toBe(503);
  expect(failed.json()).toMatchObject({
    confirmationRequired: true,
    retryAfterSeconds: 60,
    method: 'otp',
    expiresInSeconds: 600,
  });
  const { challengeId } = failed.json<{ challengeId: string }>();
  const original = otp(sendMail.mock.calls[0][0]);
  const resend = () => email({ challengeId }, '/resend');
  expect((await resend()).status).toBe(429);
  expect((await email(address)).status).toBe(429);

  for (let i = 0; i < 4; i++) {
    await changes.update(challengeId, {
      lastSentAt: secondsAgo(61),
      attempts: 3,
    });
    expect((await resend()).status).toBe(202);
    expect((await changes.findOneByOrFail({ id: challengeId })).attempts).toBe(
      0,
    );
    if (i === 0) {
      expect(otp(mailbox[0])).not.toBe(original);
      expect(
        (await email({ challengeId, code: original }, '/confirm')).status,
      ).toBe(400);
    }
  }

  await changes.update(challengeId, { lastSentAt: secondsAgo(61) });
  expect((await resend()).status).toBe(429);
  expect(sendMail).toHaveBeenCalledTimes(5);
});

it('keeps the magic token in the URL fragment and only consumes it on POST', async () => {
  const { request, email, mailbox, changes } = await profileApp({
    EMAIL_CHANGE_METHOD: 'magic_link',
  });
  const { challengeId } = (await email(address)).json<{
    challengeId: string;
  }>();
  const link = new URL(mailbox[0].text.split('\n')[1]);
  const token = new URLSearchParams(link.hash.slice(1)).get('token')!;
  expect(link.search).toBe('');
  expect(token.split('.')[0]).toBe(challengeId);
  expect(Buffer.from(token.split('.')[1], 'base64url')).toHaveLength(32);
  const page = await request(link.pathname, { method: 'GET' });
  expect(page.status).toBe(200);
  expect(page.text).not.toContain(token);

  const wrong = token.replace(
    /\.[A-Za-z0-9_-]/,
    token.split('.')[1][0] === 'x' ? '.y' : '.x',
  );
  expect((await email({ token: wrong }, '/confirm')).status).toBe(400);
  expect((await changes.findOneByOrFail({ id: challengeId })).attempts).toBe(0);
  expect((await email({ token }, '/confirm')).status).toBe(200);
  expect((await email({ token }, '/confirm')).status).toBe(400);
});

it('revokes replaced and overridden challenges but leaves an email no-op unchanged', async () => {
  const { email, admin, patch, changes, mailbox } = await profileApp();
  const { challengeId } = (await email(address)).json<{
    challengeId: string;
  }>();
  await changes.update(challengeId, { lastSentAt: secondsAgo(61) });
  const { challengeId: currentId } = (
    await email({ newEmail: 'another@example.test' })
  ).json<{ challengeId: string }>();
  expect((await email({ challengeId }, '/resend')).status).toBe(400);
  expect((await patch({ email: 'admin@example.test' }, admin)).status).toBe(
    409,
  );
  expect((await patch({ email: 'MEMBER@example.test' }, admin)).status).toBe(
    200,
  );
  expect(
    (await changes.findOneByOrFail({ id: currentId })).consumedAt,
  ).toBeNull();

  expect((await patch({ email: 'direct@example.test' }, admin)).status).toBe(
    200,
  );
  expect(
    (await email({ challengeId: currentId, code: otp(mailbox[1]) }, '/confirm'))
      .status,
  ).toBe(409);
  expect((await email({ challengeId: currentId }, '/resend')).status).toBe(409);
  expect(mailbox).toHaveLength(2);
});

it('resolves a race for one address using the unique index and commits the losing challenge', async () => {
  const { email, admin, member, memberId, mailbox, changes } =
    await profileApp();
  const destination = { newEmail: randomUUID() + '@example.test' };
  const create = async (cookie: string, id: string) => {
    const { challengeId } = (await email(destination, '', cookie, id)).json<{
      challengeId: string;
    }>();
    const code = otp(mailbox.at(-1)!);
    return {
      challengeId,
      confirm: () => email({ challengeId, code }, '/confirm', cookie, id),
    };
  };
  const requests = [
    await create(admin, bootstrapId),
    await create(member, memberId),
  ];
  const results = await Promise.all(requests.map((entry) => entry.confirm()));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const loser = requests[results.findIndex((r) => r.status === 409)];
  expect(
    (await changes.findOneByOrFail({ id: loser.challengeId })).consumedReason,
  ).toBe('email_conflict');
  expect((await loser.confirm()).status).toBe(409);
});

it('keeps the previous email and allows another confirmation after a transaction rollback', async () => {
  const { app, email, changes, users, mailbox, memberId } = await profileApp();
  const { challengeId } = (await email(address)).json<{
    challengeId: string;
  }>();
  const confirm = () =>
    email({ challengeId, code: otp(mailbox[0]) }, '/confirm');

  jest
    .spyOn(app.get(UsersService), 'profile')
    .mockRejectedValueOnce(Object.assign(new Error(), { code: 'ECONNRESET' }));

  expect((await confirm()).status).toBe(503);
  expect(
    (await changes.findOneByOrFail({ id: challengeId })).consumedAt,
  ).toBeNull();
  expect((await users.findOneByOrFail({ id: memberId })).email).toBe(
    'member@example.test',
  );
  expect((await confirm()).status).toBe(200);
});
