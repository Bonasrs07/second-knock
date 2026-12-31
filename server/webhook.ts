import { Hono } from 'hono';
import type { Env } from './env';
import type { Kind, Notice, Outcome } from './ledger';
import { record } from './ledger';
import { findShop } from './shops';
import { isGenuine } from './signature';

export type Answer = Outcome | 'refused' | 'not used';

/** Approved and settled are two moments of the same money. */
const KINDS: Record<string, Kind> = {
  'payment.approved': 'payment',
  'payment.settled': 'payment',
  'refund.made': 'refund',
};
const KNOCKS_PER_SHOP = 300;

function read(body: string): Notice | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, type, movement, payment, cents } = raw as Record<string, unknown>;
  const text = (value: unknown): value is string => typeof value === 'string' && /^[\w.]{1,40}$/.test(value);
  if (!text(id) || !text(type) || !text(movement) || !text(payment)) return null;
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents <= 0) return null;
  return { id, type, movement, payment, cents };
}

/**
 * The door the gateway knocks on. The status is the whole conversation:
 * 200 means "I have it, stop", and anything else makes a gateway come back later.
 * A failure while writing becomes a 500, so the notice is sent again and nothing is lost.
 */
export const webhook = new Hono<{ Bindings: Env }>().post('/hooks/:shop', async (c) => {
  const shop = await findShop(c.env.DB, c.req.param('shop'));
  if (!shop) return c.json({ error: 'No such shop' }, 404);
  if (shop.knocks >= KNOCKS_PER_SHOP) return c.json({ error: 'This demo shop is full' }, 429);

  // First the signature, on the untouched text. Until it is right, nothing in the body is believed.
  const body = await c.req.text();
  const genuine = await isGenuine(shop.secret, c.req.header('Dovecote-Signature'), body);
  const notice = read(body);

  /** For the list on the page only: a notice that changes nothing in the books. */
  const mention = async (outcome: 'refused' | 'not used', { id, type, movement, payment, cents }: Notice): Promise<void> => {
    await c.env.DB.prepare('INSERT INTO knocks (shop, notice, type, movement, payment, cents, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(shop.id, id, type, movement, payment, cents, outcome)
      .run();
  };

  if (!genuine) {
    if (notice) await mention('refused', notice);
    return c.json({ outcome: 'refused' }, 401);
  }
  if (!notice) return c.json({ error: 'This is not a notice' }, 400);

  const kind = KINDS[notice.type];
  if (!kind) {
    await mention('not used', notice);
    return c.json({ outcome: 'not used' });
  }
  return c.json({ outcome: await record(c.env.DB, shop.id, kind, notice) });
});
