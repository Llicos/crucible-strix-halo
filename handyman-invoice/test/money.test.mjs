import assert from "node:assert/strict";
import test from "node:test";
import { formatUsd, invoiceTotals, lineAmountCents, taxCents } from "../lib/money.mjs";

test("line amounts use quantity thousandths and round to the cent", () => {
  assert.equal(lineAmountCents(1500, 8000), 12000);
  assert.equal(lineAmountCents(333, 1000), 333);
});

test("invoice totals add tax after the subtotal", () => {
  const totals = invoiceTotals([
    { quantity_milli: 2000, rate_cents: 7500 },
    { quantity_milli: 3000, rate_cents: 1250 },
  ], 825);
  assert.equal(totals.subtotal_cents, 18750);
  assert.equal(totals.tax_cents, 1547);
  assert.equal(totals.total_cents, 20297);
  assert.equal(taxCents(18750, 825), 1547);
  assert.equal(formatUsd(20297), "$202.97");
});
