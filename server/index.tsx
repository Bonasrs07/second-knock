import { Hono } from 'hono';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import type { Env } from './env';
import { isSituation, send, sendLate } from './gateway';
import { overview } from './overview';
import { Page, Problem } from './page';
import type { Shop } from './shops';
import { DemoIsFull, findShop, openShop } from './shops';
import { webhook } from './webhook';

const COOKIE = 'shop';
type C = Context<{ Bindings: Env }>;

const app = new Hono<{ Bindings: Env }>();

app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      fontSrc: ["'self'"],
      imgSrc: ["'self'"],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
    },
  }),
);

app.route('/', webhook);

const visitorShop = async (c: C): Promise<Shop | null> => {
  const id = getCookie(c, COOKIE);
  return id ? findShop(c.env.DB, id) : null;
};

app.get('/', async (c) => {
  const shop = await visitorShop(c);
  c.header('Cache-Control', 'no-store');
  return c.html(<Page {...(shop ? await overview(c.env, shop) : { gateway: 0, books: 0, naive: 0, payments: [] })} />);
});

app.post('/send', csrf(), async (c) => {
  const { situation, payment } = await c.req.parseBody();
  let shop = await visitorShop(c);
  if (!shop) {
    shop = await openShop(c.env.DB);
    setCookie(c, COOKIE, shop.id, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 24 * 60 * 60 });
  }
  if (isSituation(situation)) await send(c.env, shop, situation);
  else if (typeof payment === 'string') await sendLate(c.env, shop, payment);
  return c.redirect('/', 303);
});

app.post('/start-over', csrf(), (c) => {
  setCookie(c, COOKIE, '', { path: '/', secure: true, maxAge: 0 });
  return c.redirect('/', 303);
});

app.notFound((c) => c.html(<Problem title="This page does not exist" />, 404));

app.onError((error, c) => {
  if (error instanceof DemoIsFull) return c.html(<Problem title="The demo is full today. Please come back tomorrow." />, 503);
  if ('getResponse' in error) return error.getResponse();
  console.error(error);
  // For the gateway a 500 means "send it again".
  return c.req.path.startsWith('/hooks/') ? c.json({ error: 'Try again' }, 500) : c.html(<Problem title="Something failed. Please try again." />, 500);
});

export default app;
