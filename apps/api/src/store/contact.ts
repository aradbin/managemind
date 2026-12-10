// The storefront's contact form (theme-replacement-plan D4, T11): a message
// from a shopper, emailed to the store's contact address with the shopper's
// address as Reply-To. Nothing is stored. Rate-limited per IP and per store,
// checked by Turnstile where the widget runs, and a filled honeypot is
// answered as sent without sending.
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { TenantTx } from '@managemind/core';
import { schema } from '@managemind/db';
import { AppError } from '@managemind/shared';
import { escapeHtml } from '@managemind/shared/rich-text';
import { tenantSettings } from '@managemind/shared/settings';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { createShopperMailer, shopperEmailReady } from '../auth/email';
import type { AppEnv } from '../env';
import { verifyTurnstile } from '../turnstile';
import { shopSiteKey } from '../turnstile-hosts';
import { limiterFor, shopperIp, withShopStore } from './commerce';

const Host = z.object({ 'x-forwarded-host': z.string().min(1).max(253) });

export const ContactMessage = z.object({
  email: z.email().max(254),
  subject: z.string().trim().min(1).max(150),
  message: z.string().trim().min(1).max(5000),
  turnstileToken: z.string().max(2048).optional(),
  /** The honeypot: people never see it, so only bots fill it. */
  my_name: z.string().max(200).optional(),
});

export const CONTACT_ROUTES = {
  options: createRoute({
    method: 'get',
    path: '/v1/store/contact',
    tags: ['store'],
    summary: 'Whether the contact form can be sent, and the Turnstile site key it needs',
    request: { headers: Host },
    responses: {
      200: {
        content: {
          'application/json': {
            schema: z.object({ open: z.boolean(), turnstileSiteKey: z.string().nullable() }),
          },
        },
        description: 'The form’s options',
      },
    },
  }),
  contact: createRoute({
    method: 'post',
    path: '/v1/store/contact',
    tags: ['store'],
    summary: 'Send the store a message from its contact page',
    request: {
      headers: Host,
      body: { content: { 'application/json': { schema: ContactMessage } }, required: true },
    },
    responses: {
      202: {
        content: { 'application/json': { schema: z.object({ sent: z.literal(true) }) } },
        description: 'The message is on its way',
      },
      404: { description: 'The store has no contact email' },
      422: { description: 'A field is invalid' },
      429: { description: 'Too many messages' },
    },
  }),
} as const;

/** The email's text and HTML: the shopper's words, escaped. */
export function contactEmail(
  store: string,
  input: { email: string; subject: string; message: string },
) {
  const subject = `${store}: ${input.subject}`.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const text = `From: ${input.email}\n\n${input.message}\n`;
  const html = `<p><strong>From:</strong> ${escapeHtml(input.email)}</p>\n<p>${escapeHtml(input.message).replace(/\n/g, '<br>')}</p>\n`;
  return { subject, text, html };
}

/** The store's contact address, when the form can reach it. */
async function recipient(c: Context<AppEnv>, tx: TenantTx) {
  const [tenant] = await tx.db
    .select({ name: schema.tenants.name, settings: schema.tenants.settings })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tx.tenantId));
  const to = tenant ? tenantSettings.parse(tenant.settings).profile?.contactEmail : undefined;
  return tenant && to && shopperEmailReady(c.var.config) ? { name: tenant.name, to } : null;
}

export function registerContact(app: OpenAPIHono<AppEnv>): void {
  app.openapi(CONTACT_ROUTES.options, (async (c: Context<AppEnv>) => {
    const body = await withShopStore(c, (run) =>
      run(async (tx) => ({
        open: (await recipient(c, tx)) !== null,
        turnstileSiteKey: await shopSiteKey(c, tx),
      })),
    );
    c.header('Cache-Control', 'no-store');
    return c.json(body, 200);
  }) as never);

  app.openapi(CONTACT_ROUTES.contact, (async (c: Context<AppEnv>) => {
    const parsed = ContactMessage.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      throw new AppError('validation_failed', {
        fields: parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const input = parsed.data;
    const host = c.req.header('x-forwarded-host') ?? '';
    const ip = shopperIp(c);
    c.header('Cache-Control', 'no-store');
    const store = await withShopStore(c, async (run, tenantId) => {
      const [to, siteKey] = await run(
        async (tx) => [await recipient(c, tx), await shopSiteKey(c, tx)] as const,
      );
      if (!to) throw new AppError('not_found');
      await limiterFor(c).check('contact:ip', ip);
      await limiterFor(c).check('contact:tenant', tenantId);
      if (siteKey) {
        await verifyTurnstile(c.env.TURNSTILE_SECRET_KEY, input.turnstileToken, { host, ip });
      }
      return to;
    });
    if (!input.my_name) {
      createShopperMailer(c.env, c.var.config, c.executionCtx, {
        name: store.name,
        replyTo: input.email,
      }).sendLater({ to: store.to, ...contactEmail(store.name, input) }, 'contact');
    }
    return c.json({ sent: true as const }, 202);
  }) as never);
}
