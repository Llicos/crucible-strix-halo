/** Integer-cent money helpers. Quantities use thousandths so 1.5 hours stays exact. */

export function quantityMilli(quantity) {
  const n = Number(quantity);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1000);
}

export function dollarsToCents(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

export function lineAmountCents(quantityMilliValue, rateCents) {
  return Math.round((quantityMilliValue * rateCents) / 1000);
}

export function taxCents(subtotalCents, taxRateBps) {
  return Math.round((subtotalCents * taxRateBps) / 10000);
}

export function invoiceTotals(lines, taxRateBps) {
  let subtotal = 0;
  const computed = lines.map((line) => {
    const amount = lineAmountCents(line.quantity_milli, line.rate_cents);
    subtotal += amount;
    return { ...line, amount_cents: amount };
  });
  const tax = taxCents(subtotal, taxRateBps);
  return {
    lines: computed,
    subtotal_cents: subtotal,
    tax_cents: tax,
    total_cents: subtotal + tax,
  };
}

export function formatUsd(cents) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars.toLocaleString("en-US")}.${remainder}`;
}

export function formatQuantity(milli) {
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}
