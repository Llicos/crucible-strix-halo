import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, openDatabase } from "./lib/db.mjs";
import { renderPrintPage } from "./lib/print.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "public");
const dataDir = path.resolve(process.env.HANDYMAN_DATA_DIR || path.join(root, "data"));
const store = createStore(openDatabase(dataDir));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/html; charset=utf-8" : "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(Object.assign(new Error("Request body is too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Request body must be JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function idFrom(pathname, prefix) {
  const match = pathname.match(new RegExp(`^${prefix}/(\\d+)(?:/([a-z]+))?$`));
  if (!match) return null;
  return { id: Number(match[1]), action: match[2] || "" };
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method || "GET";

  if (pathname === "/api/health" && method === "GET") {
    send(res, 200, { ok: true });
    return;
  }
  if (pathname === "/api/dashboard" && method === "GET") {
    send(res, 200, store.dashboard());
    return;
  }
  if (pathname === "/api/settings" && method === "GET") {
    send(res, 200, store.settings());
    return;
  }
  if (pathname === "/api/settings" && method === "PUT") {
    send(res, 200, store.updateSettings(await readBody(req)));
    return;
  }

  if (pathname === "/api/clients" && method === "GET") {
    send(res, 200, store.listClients());
    return;
  }
  if (pathname === "/api/clients" && method === "POST") {
    send(res, 201, store.saveClient(await readBody(req)));
    return;
  }
  const client = idFrom(pathname, "/api/clients");
  if (client && method === "GET") {
    send(res, 200, store.getClient(client.id));
    return;
  }
  if (client && method === "PUT") {
    send(res, 200, store.saveClient(await readBody(req), client.id));
    return;
  }
  if (client && method === "DELETE") {
    store.deleteClient(client.id);
    send(res, 200, { ok: true });
    return;
  }

  if (pathname === "/api/jobs" && method === "GET") {
    const clientId = searchParams.get("client_id");
    send(res, 200, store.listJobs(clientId ? Number(clientId) : undefined));
    return;
  }
  if (pathname === "/api/jobs" && method === "POST") {
    send(res, 201, store.saveJob(await readBody(req)));
    return;
  }
  const job = idFrom(pathname, "/api/jobs");
  if (job && method === "GET") {
    send(res, 200, store.getJob(job.id));
    return;
  }
  if (job && method === "PUT") {
    send(res, 200, store.saveJob(await readBody(req), job.id));
    return;
  }
  if (job && method === "DELETE") {
    store.deleteJob(job.id);
    send(res, 200, { ok: true });
    return;
  }

  if (pathname === "/api/invoices" && method === "GET") {
    send(res, 200, store.listInvoices({
      clientId: searchParams.get("client_id") ? Number(searchParams.get("client_id")) : undefined,
      status: searchParams.get("status") || undefined,
    }));
    return;
  }
  if (pathname === "/api/invoices" && method === "POST") {
    send(res, 201, store.saveInvoice(await readBody(req)));
    return;
  }
  const invoice = idFrom(pathname, "/api/invoices");
  if (invoice && invoice.action === "status" && method === "POST") {
    const body = await readBody(req);
    send(res, 200, store.setInvoiceStatus(invoice.id, body.status));
    return;
  }
  if (invoice && !invoice.action && method === "GET") {
    send(res, 200, store.getInvoice(invoice.id));
    return;
  }
  if (invoice && !invoice.action && method === "PUT") {
    send(res, 200, store.saveInvoice(await readBody(req), invoice.id));
    return;
  }
  if (invoice && !invoice.action && method === "DELETE") {
    store.deleteInvoice(invoice.id);
    send(res, 200, { ok: true });
    return;
  }

  send(res, 404, { error: "Not found" });
}

function serveStatic(req, res, pathname) {
  const relative = pathname === "/" ? "/index.html" : pathname;
  const resolved = path.normalize(path.join(publicDir, relative));
  if (!resolved.startsWith(publicDir + path.sep) && resolved !== publicDir) {
    send(res, 400, { error: "Bad path" });
    return;
  }
  if (existsSync(resolved) && statSync(resolved).isFile()) {
    const type = TYPES[path.extname(resolved)] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(resolved).pipe(res);
    return;
  }
  const index = path.join(publicDir, "index.html");
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  createReadStream(index).pipe(res);
}

export function createAppServer() {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }
      const printMatch = url.pathname.match(/^\/invoices\/(\d+)\/print$/);
      if (printMatch && (req.method || "GET") === "GET") {
        const invoice = store.getInvoice(Number(printMatch[1]));
        send(res, 200, renderPrintPage(invoice, store.settings()));
        return;
      }
      if ((req.method || "GET") !== "GET" && (req.method || "GET") !== "HEAD") {
        send(res, 405, { error: "Method not allowed" });
        return;
      }
      serveStatic(req, res, url.pathname);
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error(error);
      send(res, status, { error: status >= 500 ? "Server error" : error.message });
    }
  });
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Handyman invoices listening on http://${host}:${port}`);
    console.log(`Data directory: ${dataDir}`);
  });
}
