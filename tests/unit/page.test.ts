import { afterAll, beforeAll, expect, it } from 'vitest';
import app from '../../server/index';
import type { Situation } from '../../server/gateway';
import { localDatabase } from './setup';

let platform: Awaited<ReturnType<typeof localDatabase>>;
beforeAll(async () => void (platform = await localDatabase()));
afterAll(() => platform.dispose());

/** A visitor without JavaScript: sends the forms and keeps the cookie. */
function visitor() {
  let cookie = '';
  return async (path: string, fields?: Record<string, string>) => {
    const response = await app.request(
      `http://demo.test${path}`,
      {
        headers: { cookie, origin: 'http://demo.test', ...(fields && { 'content-type': 'application/x-www-form-urlencoded' }) },
        ...(fields && { method: 'POST', body: new URLSearchParams(fields).toString() }),
      },
      platform.env,
    );
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const page = await (await app.request('http://demo.test/', { headers: { cookie } }, platform.env)).text();
    const value = (id: string): string | undefined => new RegExp(`id="${id}">([^<]+)`).exec(page)?.[1];
    return { status: response.status, page, sums: [value('gateway'), value('books'), value('naive')] };
  };
}

it.each<[Situation, string[]]>([
  ['once', ['$40.00', '$40.00', '$40.00']],
  ['repeated', ['$40.00', '$40.00', '$120.00']],
  ['settled', ['$40.00', '$40.00', '$80.00']],
  ['forged', ['$40.00', '$40.00', '$4,040.00']],
  ['storm', ['$53.88', '$53.88', '$187.76']],
])('situation "%s": the books match the gateway', async (situation, sums) => {
  expect(await visitor()('/send', { situation })).toMatchObject({ status: 303, sums });
});

it('waits for the late payment, then matches', async () => {
  const go = visitor();
  const early = await go('/send', { situation: 'early' });
  expect(early.sums).toEqual(['$30.00', '$0.00', '-$10.00']);
  expect(early.page).toContain('still on the way');
  expect((await go('/send', { payment: 'pay_1' })).sums).toEqual(['$30.00', '$30.00', '$30.00']);
});

it('stays under the 50 queries that the free plan allows for one request', async () => {
  let queries = 0;
  const { DB } = platform.env;
  const counting = {
    prepare: (sql: string) => (queries++, DB.prepare(sql)),
    batch: (statements: Parameters<typeof DB.batch>[0]) => DB.batch(statements),
  } as typeof DB;
  const response = await app.request(
    'http://demo.test/send',
    { method: 'POST', body: 'situation=storm', headers: { origin: 'http://demo.test', 'content-type': 'application/x-www-form-urlencoded' } },
    { DB: counting },
  );
  expect(response.status).toBe(303);
  expect(queries).toBeGreaterThan(20);
  expect(queries).toBeLessThanOrEqual(50);
});

it('does not write anything for somebody who only looks', async () => {
  const count = (): Promise<number | null> => platform.env.DB.prepare('SELECT count(*) AS n FROM shops').first<number>('n');
  const before = await count();
  expect((await visitor()('/')).status).toBe(200);
  expect(await count()).toBe(before);
});

it('gives each visitor an own shop, and a new one after starting over', async () => {
  const [one, two] = [visitor(), visitor()];
  await one('/send', { situation: 'repeated' });
  expect((await two('/')).sums[1]).toBe('$0.00');
  expect((await one('/start-over', {})).sums[1]).toBe('$0.00');
});

it('refuses a form sent from another site', async () => {
  const response = await app.request(
    'http://demo.test/send',
    { method: 'POST', body: 'situation=once', headers: { origin: 'http://evil.test', 'content-type': 'application/x-www-form-urlencoded' } },
    platform.env,
  );
  expect(response.status).toBe(403);
});

it('deletes a shop and everything in it after a day', async () => {
  await visitor()('/send', { situation: 'storm' });
  await platform.env.DB.prepare('UPDATE shops SET created_at = 0').run();
  await visitor()('/send', { situation: 'once' });
  for (const table of ['shops', 'ledger', 'knocks', 'gateway_payments']) {
    expect(await platform.env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first('n')).toBe(1);
  }
});
