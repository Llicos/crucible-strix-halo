import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { invoiceTotals } from "./money.mjs";

const JOB_STATUSES = new Set(["scheduled", "in_progress", "done", "cancelled"]);
const INVOICE_STATUSES = new Set(["draft", "sent", "paid"]);
const LINE_KINDS = new Set(["labor", "material"]);

export function openDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "invoices.db"));
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      business_name TEXT NOT NULL DEFAULT 'Handyman',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      invoice_prefix TEXT NOT NULL DEFAULT 'INV-',
      next_invoice_number INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id),
      address TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('scheduled', 'in_progress', 'done', 'cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY,
      number TEXT NOT NULL UNIQUE,
      client_id INTEGER NOT NULL REFERENCES clients(id),
      job_id INTEGER REFERENCES jobs(id),
      status TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'paid')),
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL DEFAULT '',
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invoice_lines (
      id INTEGER PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('labor', 'material')),
      description TEXT NOT NULL,
      quantity_milli INTEGER NOT NULL,
      rate_cents INTEGER NOT NULL,
      sort_order INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO settings (id) VALUES (1);
  `);
  return db;
}

function nowIso() {
  return new Date().toISOString();
}

function text(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function requiredName(value, label) {
  const name = text(value, 200);
  if (!name) throw Object.assign(new Error(`${label} is required`), { status: 400 });
  return name;
}

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function today() {
  return localDate();
}

function plusDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function isDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function createStore(db) {
  const getSettings = db.prepare("SELECT * FROM settings WHERE id = 1");

  function settings() {
    return getSettings.get();
  }

  function updateSettings(body) {
    const tax = Number(body.tax_rate_bps);
    if (!Number.isInteger(tax) || tax < 0 || tax > 10000) fail("Tax rate must be between 0 and 100 percent");
    const prefix = text(body.invoice_prefix, 20) || "INV-";
    db.prepare(`
      UPDATE settings SET
        business_name = ?, phone = ?, email = ?, address = ?,
        tax_rate_bps = ?, invoice_prefix = ?
      WHERE id = 1
    `).run(
      text(body.business_name, 200) || "Handyman",
      text(body.phone, 80),
      text(body.email, 200),
      text(body.address, 500),
      tax,
      prefix,
    );
    return settings();
  }

  function listClients() {
    return db.prepare("SELECT * FROM clients ORDER BY name COLLATE NOCASE").all();
  }

  function getClient(id) {
    const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
    if (!client) fail("Client not found", 404);
    const jobs = db.prepare("SELECT * FROM jobs WHERE client_id = ? ORDER BY id DESC").all(id);
    const invoices = listInvoices({ clientId: id });
    return { ...client, jobs, invoices };
  }

  function saveClient(body, id) {
    const name = requiredName(body.name, "Client name");
    const stamp = nowIso();
    if (id) {
      const existing = db.prepare("SELECT id FROM clients WHERE id = ?").get(id);
      if (!existing) fail("Client not found", 404);
      db.prepare(`
        UPDATE clients SET name = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(name, text(body.phone, 80), text(body.email, 200), text(body.address, 500), text(body.notes, 2000), stamp, id);
      return getClient(id);
    }
    const result = db.prepare(`
      INSERT INTO clients (name, phone, email, address, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(name, text(body.phone, 80), text(body.email, 200), text(body.address, 500), text(body.notes, 2000), stamp, stamp);
    return getClient(Number(result.lastInsertRowid));
  }

  function deleteClient(id) {
    const client = db.prepare("SELECT id FROM clients WHERE id = ?").get(id);
    if (!client) fail("Client not found", 404);
    const jobs = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE client_id = ?").get(id).n;
    const invoices = db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE client_id = ?").get(id).n;
    if (jobs || invoices) fail("Remove this client's jobs and invoices before deleting the client", 409);
    db.prepare("DELETE FROM clients WHERE id = ?").run(id);
  }

  function listJobs(clientId) {
    if (clientId) {
      return db.prepare(`
        SELECT jobs.*, clients.name AS client_name
        FROM jobs JOIN clients ON clients.id = jobs.client_id
        WHERE jobs.client_id = ?
        ORDER BY jobs.id DESC
      `).all(clientId);
    }
    return db.prepare(`
      SELECT jobs.*, clients.name AS client_name
      FROM jobs JOIN clients ON clients.id = jobs.client_id
      ORDER BY jobs.id DESC
    `).all();
  }

  function getJob(id) {
    const job = db.prepare(`
      SELECT jobs.*, clients.name AS client_name
      FROM jobs JOIN clients ON clients.id = jobs.client_id
      WHERE jobs.id = ?
    `).get(id);
    if (!job) fail("Job not found", 404);
    return job;
  }

  function saveJob(body, id) {
    const clientId = Number(body.client_id);
    if (!db.prepare("SELECT id FROM clients WHERE id = ?").get(clientId)) fail("Choose a client for this job");
    const status = text(body.status, 40) || "scheduled";
    if (!JOB_STATUSES.has(status)) fail("Job status must be scheduled, in progress, done, or cancelled");
    const description = requiredName(body.description, "Job description");
    const stamp = nowIso();
    if (id) {
      getJob(id);
      db.prepare(`
        UPDATE jobs SET client_id = ?, address = ?, description = ?, status = ?, updated_at = ?
        WHERE id = ?
      `).run(clientId, text(body.address, 500), description, status, stamp, id);
      return getJob(id);
    }
    const result = db.prepare(`
      INSERT INTO jobs (client_id, address, description, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(clientId, text(body.address, 500), description, status, stamp, stamp);
    return getJob(Number(result.lastInsertRowid));
  }

  function deleteJob(id) {
    getJob(id);
    const invoices = db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE job_id = ?").get(id).n;
    if (invoices) fail("Remove invoices linked to this job before deleting it", 409);
    db.prepare("DELETE FROM jobs WHERE id = ?").run(id);
  }

  function linesFor(invoiceId) {
    return db.prepare(`
      SELECT id, kind, description, quantity_milli, rate_cents, sort_order
      FROM invoice_lines WHERE invoice_id = ? ORDER BY sort_order, id
    `).all(invoiceId);
  }

  function decorateInvoice(row) {
    const totals = invoiceTotals(linesFor(row.id), row.tax_rate_bps);
    return {
      ...row,
      client_name: row.client_name,
      lines: totals.lines,
      subtotal_cents: totals.subtotal_cents,
      tax_cents: totals.tax_cents,
      total_cents: totals.total_cents,
    };
  }

  function listInvoices({ clientId, status } = {}) {
    const clauses = [];
    const params = [];
    if (clientId) {
      clauses.push("invoices.client_id = ?");
      params.push(clientId);
    }
    if (status) {
      if (!INVOICE_STATUSES.has(status)) fail("Unknown invoice status");
      clauses.push("invoices.status = ?");
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = db.prepare(`
      SELECT invoices.*, clients.name AS client_name, jobs.description AS job_description
      FROM invoices
      JOIN clients ON clients.id = invoices.client_id
      LEFT JOIN jobs ON jobs.id = invoices.job_id
      ${where}
      ORDER BY invoices.id DESC
    `).all(...params);
    return rows.map(decorateInvoice);
  }

  function getInvoice(id) {
    const row = db.prepare(`
      SELECT invoices.*, clients.name AS client_name, clients.phone AS client_phone,
             clients.email AS client_email, clients.address AS client_address,
             jobs.description AS job_description, jobs.address AS job_address
      FROM invoices
      JOIN clients ON clients.id = invoices.client_id
      LEFT JOIN jobs ON jobs.id = invoices.job_id
      WHERE invoices.id = ?
    `).get(id);
    if (!row) fail("Invoice not found", 404);
    return decorateInvoice(row);
  }

  function parseLines(rawLines) {
    if (!Array.isArray(rawLines) || rawLines.length === 0) fail("Add at least one labor or materials line");
    if (rawLines.length > 100) fail("An invoice can have at most 100 lines");
    return rawLines.map((line, index) => {
      const kind = text(line.kind, 20);
      if (!LINE_KINDS.has(kind)) fail("Each line must be labor or material");
      const description = requiredName(line.description, "Line description");
      const quantityMilli = Math.round(Number(line.quantity) * 1000);
      const rateCents = Math.round(Number(line.rate) * 100);
      if (!Number.isFinite(quantityMilli) || quantityMilli <= 0) fail("Quantity must be greater than zero");
      if (!Number.isFinite(rateCents) || rateCents < 0) fail("Rate cannot be negative");
      if (quantityMilli > 1_000_000_000 || rateCents > 1_000_000_000) fail("Quantity or rate is too large");
      return { kind, description, quantity_milli: quantityMilli, rate_cents: rateCents, sort_order: index };
    });
  }

  function resolveJob(clientId, jobId) {
    if (jobId === null || jobId === undefined || jobId === "") return null;
    const id = Number(jobId);
    const job = db.prepare("SELECT id, client_id FROM jobs WHERE id = ?").get(id);
    if (!job) fail("Job not found", 404);
    if (job.client_id !== clientId) fail("That job belongs to a different client");
    return id;
  }

  function saveInvoice(body, id) {
    const clientId = Number(body.client_id);
    if (!db.prepare("SELECT id FROM clients WHERE id = ?").get(clientId)) fail("Choose a client for this invoice");
    const jobId = resolveJob(clientId, body.job_id);
    const issueDate = text(body.issue_date, 10) || today();
    const dueDate = text(body.due_date, 10);
    if (!isDate(issueDate)) fail("Issue date must be YYYY-MM-DD");
    if (dueDate && !isDate(dueDate)) fail("Due date must be YYYY-MM-DD");
    let taxRateBps = body.tax_rate_bps;
    if (taxRateBps === undefined || taxRateBps === null || taxRateBps === "") taxRateBps = settings().tax_rate_bps;
    taxRateBps = Number(taxRateBps);
    if (!Number.isInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) fail("Tax rate must be between 0 and 100 percent");
    const lines = parseLines(body.lines);
    const stamp = nowIso();

    db.exec("BEGIN");
    try {
      let invoiceId = id;
      if (id) {
        const existing = db.prepare("SELECT id, status FROM invoices WHERE id = ?").get(id);
        if (!existing) fail("Invoice not found", 404);
        if (existing.status === "paid") fail("A paid invoice cannot be edited. Mark it sent first if you need to change it.", 409);
        db.prepare(`
          UPDATE invoices SET client_id = ?, job_id = ?, issue_date = ?, due_date = ?,
            tax_rate_bps = ?, notes = ?, updated_at = ?
          WHERE id = ?
        `).run(clientId, jobId, issueDate, dueDate, taxRateBps, text(body.notes, 2000), stamp, id);
        db.prepare("DELETE FROM invoice_lines WHERE invoice_id = ?").run(id);
      } else {
        const current = settings();
        const number = `${current.invoice_prefix}${String(current.next_invoice_number).padStart(4, "0")}`;
        const result = db.prepare(`
          INSERT INTO invoices (
            number, client_id, job_id, status, issue_date, due_date, tax_rate_bps, notes, created_at, updated_at
          ) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)
        `).run(number, clientId, jobId, issueDate, dueDate || plusDays(14), taxRateBps, text(body.notes, 2000), stamp, stamp);
        invoiceId = Number(result.lastInsertRowid);
        db.prepare("UPDATE settings SET next_invoice_number = next_invoice_number + 1 WHERE id = 1").run();
      }
      const insert = db.prepare(`
        INSERT INTO invoice_lines (invoice_id, kind, description, quantity_milli, rate_cents, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const line of lines) {
        insert.run(invoiceId, line.kind, line.description, line.quantity_milli, line.rate_cents, line.sort_order);
      }
      db.exec("COMMIT");
      return getInvoice(invoiceId);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function setInvoiceStatus(id, status) {
    const next = text(status, 20);
    if (!INVOICE_STATUSES.has(next)) fail("Invoice status must be draft, sent, or paid");
    const existing = db.prepare("SELECT id FROM invoices WHERE id = ?").get(id);
    if (!existing) fail("Invoice not found", 404);
    db.prepare("UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?").run(next, nowIso(), id);
    return getInvoice(id);
  }

  function deleteInvoice(id) {
    const existing = db.prepare("SELECT id FROM invoices WHERE id = ?").get(id);
    if (!existing) fail("Invoice not found", 404);
    db.prepare("DELETE FROM invoices WHERE id = ?").run(id);
  }

  function dashboard() {
    const invoices = listInvoices();
    const open = invoices.filter((invoice) => invoice.status !== "paid");
    return {
      client_count: db.prepare("SELECT COUNT(*) AS n FROM clients").get().n,
      job_count: db.prepare("SELECT COUNT(*) AS n FROM jobs").get().n,
      open_invoice_count: open.length,
      unpaid_cents: open.reduce((sum, invoice) => sum + invoice.total_cents, 0),
      paid_cents: invoices.filter((invoice) => invoice.status === "paid").reduce((sum, invoice) => sum + invoice.total_cents, 0),
      recent_jobs: listJobs().slice(0, 6),
      open_invoices: open.slice(0, 8),
    };
  }

  return {
    settings,
    updateSettings,
    listClients,
    getClient,
    saveClient,
    deleteClient,
    listJobs,
    getJob,
    saveJob,
    deleteJob,
    listInvoices,
    getInvoice,
    saveInvoice,
    setInvoiceStatus,
    deleteInvoice,
    dashboard,
  };
}
