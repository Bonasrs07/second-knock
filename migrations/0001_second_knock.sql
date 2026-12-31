-- The books. One row for each time money moved, whatever number of notices spoke of it.
CREATE TABLE ledger (
  shop     TEXT    NOT NULL,
  movement TEXT    NOT NULL, -- the gateway's id for the money, not for the notice
  payment  TEXT    NOT NULL, -- for a refund: the payment it belongs to
  kind     TEXT    NOT NULL CHECK (kind IN ('payment', 'refund')),
  cents    INTEGER NOT NULL CHECK (cents > 0),
  notice   TEXT    NOT NULL, -- the notice that was counted
  PRIMARY KEY (shop, movement)
) WITHOUT ROWID;

-- What counts. A refund that arrived before its payment is kept, and counts when the payment is there.
CREATE VIEW counted AS
SELECT entry.shop, entry.movement, entry.payment, entry.kind,
       CASE entry.kind WHEN 'payment' THEN entry.cents ELSE -entry.cents END AS cents
FROM ledger AS entry
WHERE entry.kind = 'payment'
   OR EXISTS (SELECT 1 FROM ledger AS paid WHERE paid.shop = entry.shop AND paid.movement = entry.payment);

-- Every knock on the door, for the screen. The balance never reads it.
CREATE TABLE knocks (
  seq      INTEGER PRIMARY KEY AUTOINCREMENT,
  shop     TEXT    NOT NULL,
  notice   TEXT    NOT NULL,
  type     TEXT    NOT NULL,
  movement TEXT    NOT NULL,
  payment  TEXT    NOT NULL,
  cents    INTEGER NOT NULL,
  outcome  TEXT    NOT NULL
);
CREATE INDEX knocks_by_shop ON knocks (shop, seq);

-- One shop for each visitor, with its own secret for signatures.
CREATE TABLE shops (
  id         TEXT    PRIMARY KEY,
  secret     TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX shops_by_age ON shops (created_at);

-- The other side: what the pretend gateway really did. Only the simulation and the comparison read it.
CREATE TABLE gateway_payments (
  shop     TEXT    NOT NULL,
  id       TEXT    NOT NULL,
  number   INTEGER NOT NULL,
  cents    INTEGER NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop, id)
) WITHOUT ROWID;
