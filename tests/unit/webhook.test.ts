import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { balanceOf } from '../../server/ledger';
import { openShop } from '../../server/shops';
import type { Shop } from '../../server/shops';
import { sign } from '../../server/signature';
import { webhook } from '../../server/webhook';
import { localDatabase } from './setup';

let platform: Awaited<ReturnType<typeof localDatabase>>;
let shop: Shop;
beforeAll(async () => void (platform = await localDatabase()));
afterAll(() => platform.dispose());
beforeEach(async () => void (shop = await openShop(platform.env.DB)));

type Notice = { id: string; type: string; movement: string; payment: string; cents: number };
const paid = (over: Partial<Notice> = {}): Notice => ({ id: 'ntc_1', type: 'payment.approved', movement: 'pay_1', payment: 'pay_1', cents: 4000, ...over });
const refunded = (over: Partial<Notice> = {}): Notice => ({ id: 'ntc_9', type: 'refund.made', movement: 'rfd_1', payment: 'pay_1', cents: 4000, ...over });

const now = (): number => Math.floor(Date.now() / 1000);
const knock = async (notice: unknown, header?: string | null, to: Shop = shop): Promise<Response> => {
  const body = typeof notice === 'string' ? notice : JSON.stringify(notice);
  const signature = header === undefined ? await sign(to.secret, now(), body) : header;
  return webhook.request(
    `/hooks/${to.id}`,
    { method: 'POST', body, headers: signature === null ? {} : { 'Dovecote-Signature': signature } },
    platform.env,
  );
};
const outcome = async (response: Promise<Response>): Promise<unknown> => ((await (await response).json()) as { outcome: unknown }).outcome;
const balance = (): Promise<number> => balanceOf(platform.env.DB, shop.id);

describe('notices that repeat', () => {
  it('counts the same notice once and still answers 200, so the gateway stops', async () => {
    expect(await outcome(knock(paid()))).toBe('counted');
    const again = await knock(paid());
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ outcome: 'repeated' });
    expect(await balance()).toBe(4000);
  });

  it('counts the money once when two different notices speak of it', async () => {
    await knock(paid());
    expect(await outcome(knock(paid({ id: 'ntc_2', type: 'payment.settled' })))).toBe('same money');
    expect(await balance()).toBe(4000);
  });

  it('counts once when 20 copies arrive at the same moment', async () => {
    const outcomes = await Promise.all(Array.from({ length: 20 }, () => outcome(knock(paid()))));
    expect(outcomes.filter((entry) => entry === 'counted')).toHaveLength(1);
    expect(await balance()).toBe(4000);
    // The list on the page has to tell it in the order in which it happened: first counted, then repeated.
    const knocks = await platform.env.DB.prepare('SELECT outcome FROM knocks WHERE shop = ? ORDER BY seq').bind(shop.id).all<{ outcome: string }>();
    expect(knocks.results.map((knock) => knock.outcome)).toEqual(['counted', ...Array(19).fill('repeated')]);
  });

  it('counts two refunds of the same payment, because they are different money', async () => {
    await knock(paid());
    await knock(refunded({ cents: 1000 }));
    await knock(refunded({ id: 'ntc_10', movement: 'rfd_2', cents: 500 }));
    expect(await balance()).toBe(2500);
  });
});

describe('notices out of order', () => {
  it('keeps an early refund aside, and is right once the payment arrives', async () => {
    expect(await outcome(knock(refunded({ cents: 1500 })))).toBe('waiting');
    expect(await balance()).toBe(0);
    await knock(paid());
    expect(await balance()).toBe(2500);
  });

  it('ends the same in every possible order', async () => {
    const notices = [paid(), paid({ id: 'ntc_2', type: 'payment.settled' }), refunded({ cents: 1500 }), paid()];
    const orders = <T,>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((first, i) => orders(list.toSpliced(i, 1)).map((rest) => [first, ...rest])));
    const balances = await Promise.all(
      orders(notices).map(async (order) => {
        const own = await openShop(platform.env.DB);
        for (const notice of order) await knock(notice, undefined, own);
        return balanceOf(platform.env.DB, own.id);
      }),
    );
    expect(balances).toEqual(Array(24).fill(2500));
  });
});

describe('notices that cannot be trusted', () => {
  const body = JSON.stringify(paid());

  it.each<[string, () => Promise<string | null>]>([
    ['no signature', async () => null],
    ['a signature that makes no sense', async () => 't=1,v1=zz'],
    ['another secret', () => sign('not-the-secret', now(), body)],
    ['a signature made for another amount', () => sign(shop.secret, now(), JSON.stringify(paid({ cents: 1 })))],
    ['a signature from ten minutes ago', () => sign(shop.secret, now() - 600, body)],
    ['a changed time', async () => (await sign(shop.secret, now() - 600, body)).replace(/t=\d+/, `t=${now()}`)],
  ])('refuses %s', async (_, header) => {
    expect((await knock(body, await header())).status).toBe(401);
    expect(await balance()).toBe(0);
  });

  it('refuses a correct signature on something that is not a notice', async () => {
    for (const wrong of ['{', '[]', JSON.stringify(paid({ cents: -5 })), JSON.stringify(paid({ cents: 1.5 })), JSON.stringify(paid({ movement: '' }))]) {
      expect((await knock(wrong)).status).toBe(400);
    }
    expect(await balance()).toBe(0);
  });

  it('accepts a type it does not use, without counting it', async () => {
    expect(await outcome(knock(paid({ type: 'payment.viewed' })))).toBe('not used');
    expect(await balance()).toBe(0);
  });

  it('answers 404 for a shop that does not exist', async () => {
    const response = await webhook.request(`/hooks/${crypto.randomUUID()}`, { method: 'POST', body }, platform.env);
    expect(response.status).toBe(404);
  });
});

it('does not mix two shops that use the same ids', async () => {
  await knock(paid());
  const first = shop.id;
  shop = await openShop(platform.env.DB);
  expect(await outcome(knock(paid({ cents: 700 })))).toBe('counted');
  expect([await balanceOf(platform.env.DB, first), await balance()]).toEqual([4000, 700]);
});
