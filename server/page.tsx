import type { Child } from 'hono/jsx';
import { SITUATIONS } from './gateway';
import type { Knock, Overview, PaymentView } from './overview';
import type { Answer } from './webhook';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number): string => dollars.format(cents / 100);

export function Page({ gateway, books, naive, payments }: Overview) {
  const waiting = payments.filter((payment) => payment.books === null).length;
  const verdict =
    payments.length === 0 ? 'No notices yet. Send something from the list.'
    : books === gateway ? 'Our books match the gateway.'
    : `${waiting === 1 ? 'One payment is' : `${waiting} payments are`} still on the way. Our books will match when the notice arrives.`;
  return (
    <Layout>
      <main>
        <section class="situations">
          <h2>What the gateway sends</h2>
          <form method="post" action="/send">
            {Object.entries(SITUATIONS).map(([key, { name, about }]) => (
              <button name="situation" value={key} id={key} aria-describedby={`${key}-about`}>
                <strong>{name}</strong>{' '}
                <span id={`${key}-about`}>{about}</span>
              </button>
            ))}
          </form>
        </section>

        <div class="results">
          <section class="compare">
            <h2>Where the money stands</h2>
            <dl>
              <div>
                <dt>At the gateway</dt>
                <dd id="gateway">{money(gateway)}</dd>
              </div>
              <div class="ours">
                <dt>In our books</dt>
                <dd id="books">{money(books)}</dd>
              </div>
              <div class="naive">
                <dt>If we believed every notice</dt>
                <dd id="naive">{money(naive)}</dd>
              </div>
            </dl>
            <p role="status">{verdict}</p>
          </section>

          {payments.length > 0 && (
            <section class="payments">
              <header>
                <h2>What arrived</h2>
                <form method="post" action="/start-over">
                  <button class="plain" id="start-over">Start over</button>
                </form>
              </header>
              <ol>
                {payments.map((payment) => (
                  <Slip {...payment} />
                ))}
              </ol>
            </section>
          )}
        </div>
      </main>
    </Layout>
  );
}

const TYPES: Record<string, string> = {
  'payment.approved': 'Payment approved',
  'payment.settled': 'Payment settled',
  'refund.made': 'Refund made',
};

const STAMPS: Record<Answer, { word: string; why: string; look: string }> = {
  counted: { word: 'Counted', why: 'New money.', look: 'first' },
  waiting: { word: 'Kept aside', why: 'Its payment had not arrived yet.', look: 'aside' },
  repeated: { word: 'Repeated', why: 'We had this notice.', look: 'copy' },
  'same money': { word: 'Same money', why: 'A new notice about money we had.', look: 'copy' },
  refused: { word: 'Refused', why: 'The signature is wrong.', look: 'refused' },
  'not used': { word: 'Not used', why: 'We do not need this type.', look: 'copy' },
};

function Slip({ id, number, cents, refunded, books, knocks }: PaymentView) {
  return (
    <li class="slip" id={id}>
      <h3>
        Payment {number} <span>{money(cents)}{refunded > 0 && `, ${money(refunded)} given back`}</span>
      </h3>
      <ol>
        {knocks.map((knock) => (
          <Copy {...knock} />
        ))}
      </ol>
      {books === null ? (
        <form method="post" action="/send" class="total">
          <button name="payment" value={id} id={`late-${id}`}>Let the payment notice arrive</button>
          <span>In our books: nothing yet</span>
        </form>
      ) : (
        <p class="total">
          In our books: <strong>{money(books)}</strong>
        </p>
      )}
    </li>
  );
}

/** One notice as it came through the door, on the copy it deserves. */
function Copy({ notice, type, cents, outcome }: Knock) {
  const { word, why, look } = STAMPS[outcome];
  return (
    <li class={`copy ${look}`}>
      <span class="what">
        {TYPES[type] ?? type} <code>{notice}</code>
      </span>
      <span class="cents">{money(cents)}</span>
      <span class="stamp">{word}</span>
      <span class="why">{why}</span>
    </li>
  );
}

export function Problem({ title }: { title: string }) {
  return (
    <Layout>
      <main class="problem">
        <h2>{title}</h2>
        <a href="/">Back to the demo</a>
      </main>
    </Layout>
  );
}

function Layout({ children }: { children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Second Knock, a demo of payment notices that never count twice</title>
        <meta name="description" content="Demo with a payment gateway that does not exist: notices arrive repeated, late, out of order or forged, and the balance stays right." />
        <meta name="theme-color" content="#27236f" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/assets/page.css" />
        <script type="module" src="/assets/page.js" />
      </head>
      <body>
        <header class="top">
          <h1>Second Knock</h1>
          <p>
            A demo with an invented payment gateway and no real money. Its notices arrive repeated, late, out of order or
            forged. The balance has to be right anyway.
          </p>
        </header>
        {children}
        <footer>
          <p>This demo runs on Cloudflare. For production apps I use Supabase and Vercel.</p>
          <p>
            Your data is deleted after a day. <a href="https://github.com/Bonasrs07/second-knock">Read the code</a>
          </p>
        </footer>
      </body>
    </html>
  );
}
