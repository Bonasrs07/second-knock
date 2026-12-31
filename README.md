# Second Knock

**Demo with invented data:** a payment gateway sends its notices repeated, late, out of order or forged, and the shop's balance stays right.

**[Open the live demo](https://second-knock-96a.pages.dev)**

![The books match the gateway at $58.50, while believing every notice would give $1,948.50](docs/screenshot.png)

The gateway, Dovecote, does not exist, and no real money or key is involved. You choose what goes wrong. The page compares three numbers: what the gateway really holds, what the shop worked out from the notices, and what the shop would say if it believed every notice.

## Run it

You need [Node.js](https://nodejs.org) 22. No account and no keys.

```sh
npm run demo
```

Then open http://localhost:8787.

## How it works

```mermaid
flowchart LR
  G[Pretend gateway] -->|"signed notice"| W["/hooks/:shop"]
  W --> S{Signature right?}
  S -->|no| R[401, nothing is counted]
  S -->|yes| L[(Ledger: one row for each movement of money)]
  L --> V[View: what counts]
  V --> P[Balance]
```

| Part | File |
| --- | --- |
| The door: signature, reading, status codes | `server/webhook.ts` |
| Writing money once | `server/ledger.ts` |
| Checking the signature | `server/signature.ts` |
| Tables, and the view that decides what counts | `migrations/0001_second_knock.sql` |
| The gateway that misbehaves | `server/gateway.ts` |
| The page, made on the server | `server/page.tsx` |

**Stack:** TypeScript, Hono on Cloudflare Pages Functions, D1 (SQLite), Web Crypto. The page is plain HTML with forms and works without JavaScript.

This demo runs on Cloudflare. For production apps I use Supabase and Vercel.

## Three decisions

**1. The key is the money, not the notice.** Skipping a notice id that was seen before is not enough. Gateways send different notices about the same money, for example one when a card payment is approved and one when it settles. So the ledger's primary key is the id of the *movement*. The first notice about it creates the row and `ON CONFLICT DO NOTHING` drops the others. The database decides, so 20 copies at the same moment still make one row. Looking first and writing afterwards would leave a gap in which two copies both find nothing.

**2. The balance is never stored.** It is the sum of a view over the ledger, so it cannot drift away from the entries. The view also solves the wrong order: a refund that arrives before its payment is written down at once, but it only counts when the payment is there. Nothing has to be repaired when the late notice comes.

**3. The status code is the conversation with the gateway.** A repeated notice gets a 200, because an error would make the gateway send it forever. A failure while writing gets a 500, so the gateway tries again and nothing is lost. A wrong signature gets a 401. The signature is checked on the text exactly as it arrived, before anything in it is believed, and it expires after five minutes so that a copied notice cannot be used later.

## Tests

```sh
npm test               # rules, on a local D1
npm run test:browser   # needs: npx playwright install chromium
```

- **The door** (`tests/unit/webhook.test.ts`): 20 copies at once, two notices for the same money, all 24 orders of four notices, six kinds of wrong signature.
- **The page** (`tests/unit/page.test.ts`): in each situation the books end equal to the gateway.
- **Browser** (`tests/browser/`): each situation on a computer and a phone screen, without JavaScript, and accessibility.

## Put it on Cloudflare

Everything used here exists on the free plan.

```sh
npx wrangler login
npx wrangler d1 create second-knock         # copy the id into wrangler.jsonc
npx wrangler pages project create second-knock --production-branch main
npm run deploy
```

There is no secret to set. Each visitor gets a shop with its own signing secret, made on the spot and deleted after a day. In a real shop the secret comes from the gateway and belongs in the platform's secret storage.

## Left out

- **Asking the gateway.** If a notice never arrives, a real shop finds out with a daily comparison against the gateway's own list.
- **Two notices that disagree about the amount.** Here the first one stays. A real one would call a person.
- **Work after the payment,** such as a receipt by mail. It would go to a queue, so that the answer to the gateway stays quick.
- **Disputes and more than one currency.**

Built by me with AI coding agents.
