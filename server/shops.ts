import type { D1Database } from '@cloudflare/workers-types';

/** Each visitor gets an own shop with an own secret, so no key is kept in the code. */
export type Shop = { id: string; secret: string };

const DAY = 24 * 60 * 60 * 1000;
const AT_ONCE = 500;
const TABLES = ['ledger', 'knocks', 'gateway_payments'];

export class DemoIsFull extends Error {}

export async function openShop(db: D1Database): Promise<Shop> {
  await deleteOld(db);
  const open = await db.prepare('SELECT count(*) AS n FROM shops').first<number>('n');
  if (open! >= AT_ONCE) throw new DemoIsFull();

  const shop: Shop = { id: crypto.randomUUID(), secret: crypto.randomUUID() + crypto.randomUUID() };
  await db.prepare('INSERT INTO shops (id, secret, created_at) VALUES (?, ?, ?)').bind(shop.id, shop.secret, Date.now()).run();
  return shop;
}

export function findShop(db: D1Database, id: string): Promise<(Shop & { knocks: number }) | null> {
  return db
    .prepare('SELECT id, secret, (SELECT count(*) FROM knocks WHERE shop = shops.id) AS knocks FROM shops WHERE id = ?')
    .bind(id)
    .first();
}

/** Twenty at a time, so that one visitor never waits long for the cleaning. */
async function deleteOld(db: D1Database): Promise<void> {
  const old = 'SELECT id FROM shops WHERE created_at < ? ORDER BY created_at LIMIT 20';
  const before = Date.now() - DAY;
  await db.batch([
    ...TABLES.map((table) => db.prepare(`DELETE FROM ${table} WHERE shop IN (${old})`).bind(before)),
    db.prepare(`DELETE FROM shops WHERE id IN (${old})`).bind(before),
  ]);
}
