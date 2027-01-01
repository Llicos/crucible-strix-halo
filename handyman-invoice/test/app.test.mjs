import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const dataDir = mkdtempSync(path.join(tmpdir(), "handyman-invoice-"));
process.env.HANDYMAN_DATA_DIR = dataDir;

const { createAppServer } = await import("../server.mjs");

const server = createAppServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

async function call(pathname, options = {}) {
  const response = await fetch(base + pathname, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const text = await response.text();
  const body = text && response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text;
  return { status: response.status, body };
}

test.after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("client, job, invoice, status, and print stay consistent", async () => {
  const settings = await call("/api/settings", {
    method: "PUT",
    body: JSON.stringify({
      business_name: "Neighborhood Handyman",
      phone: "555-0100",
      email: "jobs@example.com",
      address: "12 Oak Street",
      tax_rate_bps: 825,
      invoice_prefix: "INV-",
    }),
  });
  assert.equal(settings.status, 200);

  const created = await call("/api/clients", {
    method: "POST",
    body: JSON.stringify({
      name: "Pat <Cole>",
      phone: "555-0142",
      email: "pat@example.com",
      address: "88 Pine Ave",
      notes: "Side gate",
    }),
  });
  assert.equal(created.status, 201);
  const clientId = created.body.id;

  const job = await call("/api/jobs", {
    method: "POST",
    body: JSON.stringify({
      client_id: clientId,
      address: "88 Pine Ave",
      description: "Replace kitchen faucet",
      status: "in_progress",
    }),
  });
  assert.equal(job.status, 201);

  const invoice = await call("/api/invoices", {
    method: "POST",
    body: JSON.stringify({
      client_id: clientId,
      job_id: job.body.id,
      issue_date: "2026-12-31",
      due_date: "2027-01-14",
      tax_rate_bps: 825,
      notes: "Parts warranty 90 days",
      lines: [
        { kind: "labor", description: "Faucet labor", quantity: 2, rate: 75 },
        { kind: "material", description: "Faucet kit", quantity: 3, rate: 12.5 },
      ],
    }),
  });
  assert.equal(invoice.status, 201);
  assert.equal(invoice.body.status, "draft");
  assert.equal(invoice.body.number, "INV-0001");
  assert.equal(invoice.body.subtotal_cents, 18750);
  assert.equal(invoice.body.tax_cents, 1547);
  assert.equal(invoice.body.total_cents, 20297);

  const sent = await call(`/api/invoices/${invoice.body.id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "sent" }),
  });
  assert.equal(sent.body.status, "sent");

  const paid = await call(`/api/invoices/${invoice.body.id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "paid" }),
  });
  assert.equal(paid.body.status, "paid");

  const client = await call(`/api/clients/${clientId}`);
  assert.equal(client.body.invoices[0].status, "paid");
  assert.equal(client.body.jobs[0].description, "Replace kitchen faucet");

  const dashboard = await call("/api/dashboard");
  assert.equal(dashboard.body.open_invoice_count, 0);
  assert.equal(dashboard.body.paid_cents, 20297);

  const printed = await call(`/invoices/${invoice.body.id}/print`);
  assert.equal(printed.status, 200);
  assert.match(printed.body, /Neighborhood Handyman/);
  assert.match(printed.body, /INV-0001/);
  assert.match(printed.body, /Pat &lt;Cole&gt;/);
  assert.match(printed.body, /Faucet labor/);
  assert.match(printed.body, /\$202\.97/);
  assert.doesNotMatch(printed.body, /<script>/);

  const blocked = await call(`/api/invoices/${invoice.body.id}`, {
    method: "PUT",
    body: JSON.stringify({
      client_id: clientId,
      job_id: job.body.id,
      lines: [{ kind: "labor", description: "Nope", quantity: 1, rate: 10 }],
    }),
  });
  assert.equal(blocked.status, 409);
});
