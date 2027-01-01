import { formatQuantity, formatUsd } from "./money.mjs";

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function kindLabel(kind) {
  return kind === "labor" ? "Labor" : "Materials";
}

export function renderPrintPage(invoice, settings) {
  const site = invoice.job_address || invoice.client_address || "";
  const rows = invoice.lines.map((line) => `
    <tr>
      <td>${esc(kindLabel(line.kind))}</td>
      <td>${esc(line.description)}</td>
      <td class="num">${esc(formatQuantity(line.quantity_milli))}</td>
      <td class="num">${esc(formatUsd(line.rate_cents))}</td>
      <td class="num">${esc(formatUsd(line.amount_cents))}</td>
    </tr>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(invoice.number)} · ${esc(settings.business_name)}</title>
  <link rel="stylesheet" href="/print.css">
</head>
<body>
  <div class="toolbar no-print">
    <a href="/invoices/${invoice.id}">Back to invoice</a>
    <button type="button" onclick="window.print()">Print invoice</button>
  </div>
  <article class="sheet">
    <header class="sheet-head">
      <div>
        <p class="kicker">Invoice</p>
        <h1>${esc(settings.business_name || "Handyman")}</h1>
        <p>${esc(settings.address).replaceAll("\n", "<br>")}</p>
        <p>${esc([settings.phone, settings.email].filter(Boolean).join(" · "))}</p>
      </div>
      <div class="meta">
        <p><strong>${esc(invoice.number)}</strong></p>
        <p>Status: ${esc(invoice.status)}</p>
        <p>Issued: ${esc(invoice.issue_date)}</p>
        ${invoice.due_date ? `<p>Due: ${esc(invoice.due_date)}</p>` : ""}
      </div>
    </header>
    <section class="bill">
      <div>
        <h2>Bill to</h2>
        <p><strong>${esc(invoice.client_name)}</strong></p>
        <p>${esc(invoice.client_address).replaceAll("\n", "<br>")}</p>
        <p>${esc([invoice.client_phone, invoice.client_email].filter(Boolean).join(" · "))}</p>
      </div>
      <div>
        <h2>Job site</h2>
        <p>${esc(site).replaceAll("\n", "<br>") || "Not listed"}</p>
        ${invoice.job_description ? `<p>${esc(invoice.job_description)}</p>` : ""}
      </div>
    </section>
    <table>
      <thead>
        <tr>
          <th>Type</th>
          <th>Description</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <dl class="totals">
      <div><dt>Subtotal</dt><dd>${esc(formatUsd(invoice.subtotal_cents))}</dd></div>
      <div><dt>Tax (${(invoice.tax_rate_bps / 100).toFixed(2)}%)</dt><dd>${esc(formatUsd(invoice.tax_cents))}</dd></div>
      <div class="grand"><dt>Total</dt><dd>${esc(formatUsd(invoice.total_cents))}</dd></div>
    </dl>
    ${invoice.notes ? `<section class="notes"><h2>Notes</h2><p>${esc(invoice.notes).replaceAll("\n", "<br>")}</p></section>` : ""}
    <p class="thanks">Thank you for your business.</p>
  </article>
</body>
</html>`;
}
