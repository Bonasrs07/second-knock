import type { D1Database } from '@cloudflare/workers-types';
import type { Env } from './env';
import type { Notice } from './ledger';
import type { Shop } from './shops';
import { sign } from './signature';
import { webhook } from './webhook';

/**
 * Dovecote, a payment gateway that does not exist. It behaves the way real ones do on a bad day,
 * and it reaches the shop only through the webhook, with a signature, like anybody else.
 */
export const SITUATIONS = {
  once: { name: 'One payment', about: 'A guest pays and one notice arrives. The easy case.' },
  repeated: { name: 'The same notice, three times', about: 'Our answer got lost, so the gateway sends the notice again.' },
  settled: { name: 'Two notices, same money', about: 'One when the payment is approved and one when it settles.' },
  early: { name: 'The refund comes first', about: 'The notice about the payment is late.' },
  forged: { name: 'Somebody changes the amount', about: 'A copied notice with more money in it and the old signature.' },
  storm: { name: 'Everything at once', about: 'Two payments and a refund. Each notice comes twice, shuffled, all together.' },
} as const;
export type Situation = keyof typeof SITUATIONS;
export const isSituation = (value: unknown): value is Situation => typeof value === 'string' && value in SITUATIONS;

const PRICES = [4000, 1850, 6200, 2725, 9900, 1375];

export async function send(env: Env, shop: Shop, situation: Situation): Promise<void> {
  switch (situation) {
    case 'once':
      return void (await deliver(env, shop, approved(await charge(env.DB, shop))));
    case 'repeated': {
      const notice = approved(await charge(env.DB, shop));
      for (let i = 0; i < 3; i++) await deliver(env, shop, notice);
      return;
    }
    case 'settled': {
      const payment = await charge(env.DB, shop);
      await deliver(env, shop, approved(payment));
      return void (await deliver(env, shop, settled(payment)));
    }
    case 'early':
      return void (await deliver(env, shop, await refund(env.DB, shop, await charge(env.DB, shop))));
    case 'forged': {
      const notice = approved(await charge(env.DB, shop));
      await deliver(env, shop, notice);
      return void (await deliver(env, shop, notice, (body) => body.replace(/"cents":(\d+)/, '"cents":$100')));
    }
    case 'storm': {
      const [first, second] = [await charge(env.DB, shop), await charge(env.DB, shop)];
      const notices = [approved(first), settled(first), approved(second), await refund(env.DB, shop, second)];
      await Promise.all(shuffle([...notices, ...notices]).map((notice) => deliver(env, shop, notice)));
    }
  }
}

/** The late notice of a payment whose refund came first. */
export async function sendLate(env: Env, shop: Shop, id: string): Promise<void> {
  const payment = await env.DB.prepare('SELECT id, cents FROM gateway_payments WHERE shop = ? AND id = ?').bind(shop.id, id).first<Payment>();
  if (payment) await deliver(env, shop, approved(payment));
}

type Payment = { id: string; cents: number };

async function charge(db: D1Database, shop: Shop): Promise<Payment> {
  const before = await db.prepare('SELECT count(*) AS n FROM gateway_payments WHERE shop = ?').bind(shop.id).first<number>('n');
  const number = before! + 1;
  const payment: Payment = { id: `pay_${number}`, cents: PRICES[before! % PRICES.length]! };
  await db
    .prepare('INSERT INTO gateway_payments (shop, id, number, cents) VALUES (?, ?, ?, ?)')
    .bind(shop.id, payment.id, number, payment.cents)
    .run();
  return payment;
}

async function refund(db: D1Database, shop: Shop, payment: Payment): Promise<Notice> {
  const cents = Math.floor(payment.cents / 4);
  await db.prepare('UPDATE gateway_payments SET refunded = ? WHERE shop = ? AND id = ?').bind(cents, shop.id, payment.id).run();
  return { id: noticeId(), type: 'refund.made', movement: payment.id.replace('pay', 'rfd'), payment: payment.id, cents };
}

const noticeId = (): string => `ntc_${crypto.randomUUID().slice(0, 4)}`;
const approved = ({ id, cents }: Payment): Notice => ({ id: noticeId(), type: 'payment.approved', movement: id, payment: id, cents });
const settled = (payment: Payment): Notice => ({ ...approved(payment), type: 'payment.settled' });

async function deliver(env: Env, shop: Shop, notice: Notice, tamper = (body: string) => body): Promise<Response> {
  const body = JSON.stringify(notice);
  const signature = await sign(shop.secret, Math.floor(Date.now() / 1000), body);
  return webhook.request(
    `/hooks/${shop.id}`,
    { method: 'POST', body: tamper(body), headers: { 'Dovecote-Signature': signature } },
    env,
  );
}

function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}
