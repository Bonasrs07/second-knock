import type { Env } from './env';
import type { Shop } from './shops';
import type { Answer } from './webhook';

export type Knock = { seq: number; notice: string; type: string; payment: string; cents: number; outcome: Answer };
export type PaymentView = { id: string; number: number; cents: number; refunded: number; books: number | null; knocks: Knock[] };
export type Overview = {
  /** What the gateway really holds for the shop. */
  gateway: number;
  /** What the shop worked out from the notices. */
  books: number;
  /** What it would say if it believed every notice. */
  naive: number;
  payments: PaymentView[];
};

/** Everything the page shows. `books` comes from the same view as the balance. */
export async function overview(env: Env, shop: Shop): Promise<Overview> {
  const [payments, knocks] = await env.DB.batch<unknown>([
    env.DB
      .prepare(
        `SELECT id, number, cents, refunded,
                (SELECT sum(cents) FROM counted WHERE counted.shop = gateway_payments.shop AND counted.payment = gateway_payments.id) AS books
         FROM gateway_payments WHERE shop = ? ORDER BY number DESC`,
      )
      .bind(shop.id),
    env.DB.prepare('SELECT seq, notice, type, payment, cents, outcome FROM knocks WHERE shop = ? ORDER BY seq').bind(shop.id),
  ]);
  const seen = knocks!.results as Knock[];
  const views = (payments!.results as Omit<PaymentView, 'knocks'>[]).map((payment) => ({
    ...payment,
    knocks: seen.filter((knock) => knock.payment === payment.id),
  }));
  return {
    gateway: views.reduce((sum, payment) => sum + payment.cents - payment.refunded, 0),
    books: views.reduce((sum, payment) => sum + (payment.books ?? 0), 0),
    naive: seen.reduce((sum, knock) => sum + (knock.type.startsWith('refund') ? -knock.cents : knock.cents), 0),
    payments: views,
  };
}
