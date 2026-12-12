// The contact form (theme-replacement-plan D4, T11): the message is emailed
// to the store's contact address with the shopper's as Reply-To, never
// stored; a store with no contact email has no form; the honeypot sends
// nothing; messages are limited per IP.
import {
  type Actor,
  createTenant,
  systemActor,
  updateStoreProfile,
  withTenant,
} from '@managemind/core';
import { connect } from '@managemind/db/testing';
import { permissionsOf } from '@managemind/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { contactEmail } from '../src/store/contact';
import { appUrl, makeCtx, makeEnv } from './support';

const env = makeEnv({});
let app: pg.Client;
beforeAll(async () => {
  app = await connect(appUrl);
});
afterAll(() => app.end());

let seq = 0;
async function store(email: string | null) {
  const slug = `c${Date.now().toString(36)}${seq++}`;
  const { id } = await createTenant(app, systemActor, {
    slug,
    name: `Shop ${slug}`,
    defaultLocale: 'en',
    owner: { email: `${slug}@example.test`, name: 'Owner' },
  });
  const actor: Actor = {
    kind: 'user',
    userId: '0199d000-0000-7000-8000-0000000000ac',
    platformRole: null,
    permissions: permissionsOf('owner'),
    tenantId: id,
    storeRole: 'owner',
  };
  if (email) {
    await withTenant(app, id, (tx) =>
      updateStoreProfile(tx, actor, { profile: { contactEmail: email } }),
    );
  }
  return `${slug}.${env.STORE_DOMAIN}`;
}

async function send(host: string, body: unknown, ip = '203.0.113.40') {
  const ctx = makeCtx();
  const res = await createApp().request(
    '/v1/store/contact',
    {
      method: 'POST',
      headers: {
        'x-forwarded-host': host,
        'x-shopper-ip': ip,
        origin: `https://${host}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    env,
    ctx,
  );
  await ctx.settle();
  return res;
}

const inbox = async (to: string) =>
  (
    await app.query<{ subject: string; text: string; html: string }>(
      `select subject, text, html from platform.dev_emails where "to" = $1 order by created_at`,
      [to],
    )
  ).rows;

describe('the contact form', () => {
  it('emails the store with the shopper as Reply-To', async () => {
    const to = `hello-${seq}@shop.test`;
    const host = await store(to);
    const res = await send(host, {
      email: 'rina@example.test',
      subject: 'Do you ship to Sylhet?',
      message: 'Hi,\n<b>Two</b> sarees please',
    });
    expect(res.status).toBe(202);
    const mail = await inbox(to);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.subject).toMatch(/: Do you ship to Sylhet\?$/);
    expect(mail[0]?.text).toContain('rina@example.test');
    expect(mail[0]?.html).toContain('&lt;b&gt;Two&lt;/b&gt;');
  });

  it('checks the fields', async () => {
    const host = await store(`f-${seq}@shop.test`);
    const res = await send(host, { email: 'nope', subject: '', message: 'x' });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: { path: string }[] };
    expect(body.errors.map((f) => f.path).sort()).toEqual(['email', 'subject']);
  });

  it('tells the page whether the form is open', async () => {
    const options = async (host: string) => {
      const res = await createApp().request(
        '/v1/store/contact',
        { headers: { 'x-forwarded-host': host } },
        env,
        makeCtx(),
      );
      return (await res.json()) as { open: boolean; turnstileSiteKey: string | null };
    };
    expect((await options(await store(`o-${seq}@shop.test`))).open).toBe(true);
    expect((await options(await store(null))).open).toBe(false);
  });

  it('has no form without a contact email', async () => {
    const host = await store(null);
    const res = await send(host, { email: 'a@example.test', subject: 'Hi', message: 'Hello' });
    expect(res.status).toBe(404);
  });

  it('answers a filled honeypot as sent, sending nothing', async () => {
    const to = `bot-${seq}@shop.test`;
    const host = await store(to);
    const res = await send(host, {
      email: 'a@example.test',
      subject: 'Hi',
      message: 'Buy now',
      my_name: 'bot',
    });
    expect(res.status).toBe(202);
    expect(await inbox(to)).toHaveLength(0);
  });

  it('limits messages from one IP', async () => {
    const host = await store(`l-${seq}@shop.test`);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await send(
        host,
        { email: 'a@example.test', subject: 'Hi', message: `#${i}` },
        '203.0.113.41',
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(statuses[5]).toBe(429);
  });

  it('keeps line breaks out of the subject', () => {
    expect(
      contactEmail('Shop', { email: 'a@x.test', subject: 'a\r\nBcc: b', message: 'm' }).subject,
    ).toBe('Shop: a Bcc: b');
  });
});
