import type { D1Database } from '@cloudflare/workers-types';

export type Kind = 'payment' | 'refund';
/** A notice from the gateway. `movement` is the money itself, and several notices can speak of it. */
export type Notice = { id: string; type: string; movement: string; payment: string; cents: number };

/**
 * counted     the money is new
 * waiting     a refund that came before its payment: kept, and counted when the payment is there
 * repeated    the very same notice again
 * same money  another notice about money that is already in the books
 */
export type Outcome = 'counted' | 'waiting' | 'repeated' | 'same money';

/**
 * Writes money into the books once, and the notice into the list on the page.
 *
 * The primary key is the id of the money, so the database refuses a second row by itself. Looking
 * first and writing afterwards would leave a gap in which two copies both find nothing.
 *
 * Both writes are one transaction. The second one asks what the first one did: changes() is 1 when
 * the row is new, and 0 when the money was already there.
 */
export async function record(db: D1Database, shop: string, kind: Kind, notice: Notice): Promise<Outcome> {
  const { id, type, movement, payment, cents } = notice;
  const [, knock] = await db.batch<{ outcome: Outcome }>([
    db
      .prepare('INSERT INTO ledger (shop, movement, payment, kind, cents, notice) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(shop, movement, payment, kind, cents, id),
    db
      .prepare(
        `INSERT INTO knocks (shop, notice, type, movement, payment, cents, outcome)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6,
                CASE
                  WHEN changes() = 1 AND EXISTS (SELECT 1 FROM counted WHERE shop = ?1 AND movement = ?4) THEN 'counted'
                  WHEN changes() = 1 THEN 'waiting'
                  WHEN ledger.notice = ?2 THEN 'repeated'
                  ELSE 'same money'
                END
         FROM ledger WHERE shop = ?1 AND movement = ?4
         RETURNING outcome`,
      )
      .bind(shop, id, type, movement, payment, cents),
  ]);
  return knock!.results[0]!.outcome;
}

/** Never stored, always added up, so it cannot drift away from the entries. */
export async function balanceOf(db: D1Database, shop: string): Promise<number> {
  return (await db.prepare('SELECT coalesce(sum(cents), 0) AS cents FROM counted WHERE shop = ?').bind(shop).first<number>('cents'))!;
}
