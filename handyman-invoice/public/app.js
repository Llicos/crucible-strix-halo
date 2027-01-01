const app = document.querySelector("#app");

const JOB_LABELS = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

function money(cents) {
  return (Number(cents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function plusDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function qty(milli) {
  const value = Number(milli) / 1000;
  return Number.isInteger(value) ? String(value) : String(value);
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function go(path) {
  history.pushState({}, "", path);
  route();
}

function badge(status, labels = {}) {
  return el("span", { class: `badge ${status}`, text: labels[status] || status });
}

function pageHead(title, subtitle, actions = []) {
  return el("div", { class: "page-head" }, [
    el("div", {}, [el("h1", { text: title }), subtitle ? el("p", { text: subtitle }) : null]),
    el("div", { class: "toolbar" }, actions),
  ]);
}

function linkButton(href, label, className = "btn") {
  return el("a", { class: className, href, "data-link": "1", text: label });
}

function setNav() {
  const path = location.pathname;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    const target = link.getAttribute("data-nav");
    const active = target === "/" ? path === "/" : path === target || path.startsWith(`${target}/`);
    link.classList.toggle("active", active);
  });
}

function showError(error) {
  app.replaceChildren(el("div", { class: "error", text: error.message || String(error) }));
}

function field(label, name, value = "", attrs = {}) {
  const input = attrs.tag === "textarea"
    ? el("textarea", { name, ...attrs, tag: null })
    : el(attrs.tag || "input", { name, value, ...attrs, tag: null });
  if (attrs.tag === "textarea") input.value = value || "";
  return el("label", {}, [label, input]);
}

function readForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function renderHome() {
  const data = await api("/api/dashboard");
  const jobRows = data.recent_jobs.map((job) => el("tr", {}, [
    el("td", {}, [el("a", { href: `/jobs/${job.id}`, "data-link": "1", text: job.description })]),
    el("td", { text: job.client_name }),
    el("td", {}, [badge(job.status, JOB_LABELS)]),
  ]));
  const invoiceRows = data.open_invoices.map((invoice) => el("tr", {}, [
    el("td", {}, [el("a", { href: `/invoices/${invoice.id}`, "data-link": "1", text: invoice.number })]),
    el("td", { text: invoice.client_name }),
    el("td", {}, [badge(invoice.status)]),
    el("td", { class: "num", text: money(invoice.total_cents) }),
  ]));

  app.replaceChildren(
    pageHead("Today", "Clients, open jobs, and money still out.", [
      linkButton("/clients/new", "Add client"),
      linkButton("/invoices/new", "New invoice", "btn secondary"),
    ]),
    el("div", { class: "cards" }, [
      el("div", { class: "card" }, [el("span", { text: "Clients" }), el("strong", { text: String(data.client_count) })]),
      el("div", { class: "card" }, [el("span", { text: "Jobs" }), el("strong", { text: String(data.job_count) })]),
      el("div", { class: "card" }, [el("span", { text: "Open invoices" }), el("strong", { text: String(data.open_invoice_count) })]),
      el("div", { class: "card" }, [el("span", { text: "Unpaid" }), el("strong", { text: money(data.unpaid_cents) })]),
    ]),
    el("section", { class: "panel" }, [
      el("h2", { text: "Open invoices" }),
      data.open_invoices.length
        ? el("table", {}, [
          el("thead", {}, [el("tr", {}, [el("th", { text: "Invoice" }), el("th", { text: "Client" }), el("th", { text: "Status" }), el("th", { class: "num", text: "Total" })])]),
          el("tbody", {}, invoiceRows),
        ])
        : el("p", { class: "empty", text: "No open invoices." }),
    ]),
    el("section", { class: "panel" }, [
      el("h2", { text: "Recent jobs" }),
      data.recent_jobs.length
        ? el("table", {}, [
          el("thead", {}, [el("tr", {}, [el("th", { text: "Job" }), el("th", { text: "Client" }), el("th", { text: "Status" })])]),
          el("tbody", {}, jobRows),
        ])
        : el("p", { class: "empty", text: "No jobs yet." }),
    ]),
  );
}

async function renderClients() {
  const clients = await api("/api/clients");
  app.replaceChildren(
    pageHead("Clients", "People you work for.", [linkButton("/clients/new", "Add client")]),
    el("section", { class: "panel" }, [
      clients.length
        ? el("table", {}, [
          el("thead", {}, [el("tr", {}, [el("th", { text: "Name" }), el("th", { text: "Phone" }), el("th", { text: "Email" }), el("th", { text: "Address" })])]),
          el("tbody", {}, clients.map((client) => el("tr", {}, [
            el("td", {}, [el("a", { href: `/clients/${client.id}`, "data-link": "1", text: client.name })]),
            el("td", { text: client.phone || "—" }),
            el("td", { text: client.email || "—" }),
            el("td", { text: client.address || "—" }),
          ]))),
        ])
        : el("p", { class: "empty", text: "No clients yet. Add the first one to start a job." }),
    ]),
  );
}

async function renderClientForm(id) {
  const client = id ? await api(`/api/clients/${id}`) : { name: "", phone: "", email: "", address: "", notes: "" };
  const form = el("form", { class: "stack" }, [
    field("Name", "name", client.name, { required: true }),
    el("div", { class: "grid-2" }, [
      field("Phone", "phone", client.phone),
      field("Email", "email", client.email, { type: "email" }),
    ]),
    field("Address", "address", client.address, { tag: "textarea" }),
    field("Notes", "notes", client.notes, { tag: "textarea" }),
    el("div", { class: "toolbar" }, [
      el("button", { class: "btn", type: "submit", text: id ? "Save client" : "Add client" }),
      linkButton(id ? `/clients/${id}` : "/clients", "Cancel", "btn secondary"),
    ]),
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const saved = await api(id ? `/api/clients/${id}` : "/api/clients", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(readForm(form)),
      });
      go(`/clients/${saved.id}`);
    } catch (error) {
      form.prepend(el("div", { class: "error", text: error.message }));
    }
  });
  app.replaceChildren(
    pageHead(id ? "Edit client" : "Add client", "Name, phone, email, address, and notes."),
    el("section", { class: "panel" }, [form]),
  );
}

async function renderClient(id) {
  const client = await api(`/api/clients/${id}`);
  app.replaceChildren(
    pageHead(client.name, client.address || "No address on file", [
      linkButton(`/clients/${id}/edit`, "Edit", "btn secondary"),
      linkButton(`/jobs/new?client_id=${id}`, "Add job"),
      linkButton(`/invoices/new?client_id=${id}`, "New invoice", "btn secondary"),
    ]),
    el("section", { class: "panel" }, [
      el("p", { text: [client.phone, client.email].filter(Boolean).join(" · ") || "No phone or email." }),
      client.notes ? el("p", { text: client.notes }) : null,
    ]),
    el("section", { class: "panel" }, [
      el("h2", { text: "Jobs" }),
      client.jobs.length
        ? el("table", {}, [
          el("tbody", {}, client.jobs.map((job) => el("tr", {}, [
            el("td", {}, [el("a", { href: `/jobs/${job.id}`, "data-link": "1", text: job.description })]),
            el("td", { text: job.address || "" }),
            el("td", {}, [badge(job.status, JOB_LABELS)]),
          ]))),
        ])
        : el("p", { class: "empty", text: "No jobs for this client." }),
    ]),
    el("section", { class: "panel" }, [
      el("h2", { text: "Invoices" }),
      client.invoices.length
        ? el("table", {}, [
          el("tbody", {}, client.invoices.map((invoice) => el("tr", {}, [
            el("td", {}, [el("a", { href: `/invoices/${invoice.id}`, "data-link": "1", text: invoice.number })]),
            el("td", {}, [badge(invoice.status)]),
            el("td", { class: "num", text: money(invoice.total_cents) }),
          ]))),
        ])
        : el("p", { class: "empty", text: "No invoices for this client." }),
    ]),
  );
}

async function renderJobs() {
  const jobs = await api("/api/jobs");
  app.replaceChildren(
    pageHead("Jobs", "Work tied to a client.", [linkButton("/jobs/new", "Add job")]),
    el("section", { class: "panel" }, [
      jobs.length
        ? el("table", {}, [
          el("thead", {}, [el("tr", {}, [el("th", { text: "Job" }), el("th", { text: "Client" }), el("th", { text: "Address" }), el("th", { text: "Status" })])]),
          el("tbody", {}, jobs.map((job) => el("tr", {}, [
            el("td", {}, [el("a", { href: `/jobs/${job.id}`, "data-link": "1", text: job.description })]),
            el("td", { text: job.client_name }),
            el("td", { text: job.address || "—" }),
            el("td", {}, [badge(job.status, JOB_LABELS)]),
          ]))),
        ])
        : el("p", { class: "empty", text: "No jobs yet." }),
    ]),
  );
}

async function renderJobForm(id) {
  const clients = await api("/api/clients");
  if (!clients.length) {
    app.replaceChildren(
      pageHead("Add job", "Add a client first."),
      linkButton("/clients/new", "Add client"),
    );
    return;
  }
  const params = new URLSearchParams(location.search);
  const job = id
    ? await api(`/api/jobs/${id}`)
    : { client_id: Number(params.get("client_id")) || clients[0].id, address: "", description: "", status: "scheduled" };
  const clientSelect = el("select", { name: "client_id" }, clients.map((client) => {
    const option = el("option", { value: String(client.id), text: client.name });
    if (client.id === Number(job.client_id)) option.selected = true;
    return option;
  }));
  const statusSelect = el("select", { name: "status" }, Object.entries(JOB_LABELS).map(([value, label]) => {
    const option = el("option", { value, text: label });
    if (value === job.status) option.selected = true;
    return option;
  }));
  const form = el("form", { class: "stack" }, [
    el("label", {}, ["Client", clientSelect]),
    field("Job address", "address", job.address, { tag: "textarea" }),
    field("Description", "description", job.description, { tag: "textarea", required: true }),
    el("label", {}, ["Status", statusSelect]),
    el("div", { class: "toolbar" }, [
      el("button", { class: "btn", type: "submit", text: id ? "Save job" : "Add job" }),
      linkButton(id ? `/jobs/${id}` : "/jobs", "Cancel", "btn secondary"),
    ]),
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const saved = await api(id ? `/api/jobs/${id}` : "/api/jobs", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(readForm(form)),
      });
      go(`/jobs/${saved.id}`);
    } catch (error) {
      form.prepend(el("div", { class: "error", text: error.message }));
    }
  });
  app.replaceChildren(
    pageHead(id ? "Edit job" : "Add job", "Link the work to a client."),
    el("section", { class: "panel" }, [form]),
  );
}

async function renderJob(id) {
  const job = await api(`/api/jobs/${id}`);
  app.replaceChildren(
    pageHead(job.description, job.client_name, [
      linkButton(`/jobs/${id}/edit`, "Edit", "btn secondary"),
      linkButton(`/invoices/new?client_id=${job.client_id}&job_id=${job.id}`, "Invoice this job"),
    ]),
    el("section", { class: "panel stack" }, [
      el("p", {}, [badge(job.status, JOB_LABELS)]),
      el("p", { text: job.address || "No job address." }),
      el("p", {}, [el("a", { href: `/clients/${job.client_id}`, "data-link": "1", text: "Open client" })]),
    ]),
  );
}

async function renderInvoices() {
  const invoices = await api("/api/invoices");
  app.replaceChildren(
    pageHead("Invoices", "Draft, sent, and paid.", [linkButton("/invoices/new", "New invoice")]),
    el("section", { class: "panel" }, [
      invoices.length
        ? el("table", {}, [
          el("thead", {}, [el("tr", {}, [
            el("th", { text: "Number" }), el("th", { text: "Client" }), el("th", { text: "Status" }),
            el("th", { text: "Issued" }), el("th", { class: "num", text: "Total" }),
          ])]),
          el("tbody", {}, invoices.map((invoice) => el("tr", {}, [
            el("td", {}, [el("a", { href: `/invoices/${invoice.id}`, "data-link": "1", text: invoice.number })]),
            el("td", { text: invoice.client_name }),
            el("td", {}, [badge(invoice.status)]),
            el("td", { text: invoice.issue_date }),
            el("td", { class: "num", text: money(invoice.total_cents) }),
          ]))),
        ])
        : el("p", { class: "empty", text: "No invoices yet." }),
    ]),
  );
}

function lineAmount(quantity, rate) {
  const milli = Math.round(Number(quantity) * 1000);
  const cents = Math.round(Number(rate) * 100);
  if (!Number.isFinite(milli) || !Number.isFinite(cents)) return 0;
  return Math.round((milli * cents) / 1000);
}

function blankLine(kind = "labor") {
  return { kind, description: "", quantity: "1", rate: kind === "labor" ? "75" : "0" };
}

async function renderInvoiceForm(id) {
  const clients = await api("/api/clients");
  if (!clients.length) {
    app.replaceChildren(pageHead("New invoice", "Add a client first."), linkButton("/clients/new", "Add client"));
    return;
  }
  const settings = await api("/api/settings");
  const jobs = await api("/api/jobs");
  const params = new URLSearchParams(location.search);
  const invoice = id ? await api(`/api/invoices/${id}`) : null;
  if (invoice && invoice.status === "paid") {
    go(`/invoices/${id}`);
    return;
  }
  const state = {
    client_id: invoice ? invoice.client_id : Number(params.get("client_id")) || clients[0].id,
    job_id: invoice ? invoice.job_id || "" : params.get("job_id") || "",
    issue_date: invoice ? invoice.issue_date : localDate(),
    due_date: invoice ? invoice.due_date : plusDays(14),
    tax_percent: ((invoice ? invoice.tax_rate_bps : settings.tax_rate_bps) / 100).toString(),
    notes: invoice ? invoice.notes : "",
    lines: invoice
      ? invoice.lines.map((line) => ({
        kind: line.kind,
        description: line.description,
        quantity: qty(line.quantity_milli),
        rate: (line.rate_cents / 100).toFixed(2),
      }))
      : [blankLine("labor")],
  };

  const linesBox = el("div", { class: "lines" });
  const totalsBox = el("div", { class: "totals-box" });
  const jobSelect = el("select", { name: "job_id" });

  function fillJobs() {
    const current = String(state.job_id || "");
    jobSelect.replaceChildren(el("option", { value: "", text: "No job" }));
    for (const job of jobs.filter((item) => item.client_id === Number(state.client_id))) {
      const option = el("option", { value: String(job.id), text: job.description });
      if (String(job.id) === current) option.selected = true;
      jobSelect.append(option);
    }
  }

  function paintTotals() {
    const subtotal = state.lines.reduce((sum, line) => sum + lineAmount(line.quantity, line.rate), 0);
    const tax = Math.round((subtotal * Math.round(Number(state.tax_percent) * 100)) / 10000);
    totalsBox.replaceChildren(
      el("div", {}, [el("span", { text: "Subtotal" }), el("span", { text: money(subtotal) })]),
      el("div", {}, [el("span", { text: "Tax" }), el("span", { text: money(tax) })]),
      el("div", { class: "grand" }, [el("span", { text: "Total" }), el("span", { text: money(subtotal + tax) })]),
    );
  }

  function paintLines() {
    linesBox.replaceChildren(...state.lines.map((line, index) => {
      const kind = el("select", {}, [
        el("option", { value: "labor", text: "Labor" }),
        el("option", { value: "material", text: "Materials" }),
      ]);
      kind.value = line.kind;
      kind.addEventListener("change", () => { line.kind = kind.value; });
      const description = el("input", { value: line.description, placeholder: "What was done or bought" });
      description.addEventListener("input", () => { line.description = description.value; });
      const quantity = el("input", { value: line.quantity, inputmode: "decimal" });
      quantity.addEventListener("input", () => { line.quantity = quantity.value; paintTotals(); });
      const rate = el("input", { value: line.rate, inputmode: "decimal" });
      rate.addEventListener("input", () => { line.rate = rate.value; paintTotals(); });
      const amount = el("div", { class: "num", text: money(lineAmount(line.quantity, line.rate)) });
      const refreshAmount = () => { amount.textContent = money(lineAmount(line.quantity, line.rate)); };
      quantity.addEventListener("input", refreshAmount);
      rate.addEventListener("input", refreshAmount);
      const remove = el("button", { class: "btn secondary", type: "button", text: "Remove" });
      remove.addEventListener("click", () => {
        state.lines.splice(index, 1);
        if (!state.lines.length) state.lines.push(blankLine());
        paintLines();
        paintTotals();
      });
      return el("div", { class: "line" }, [
        el("label", {}, ["Type", kind]),
        el("label", {}, ["Description", description]),
        el("label", {}, ["Qty", quantity]),
        el("label", {}, ["Rate", rate]),
        amount,
        remove,
      ]);
    }));
  }

  const clientSelect = el("select", { name: "client_id" }, clients.map((client) => {
    const option = el("option", { value: String(client.id), text: client.name });
    if (client.id === Number(state.client_id)) option.selected = true;
    return option;
  }));
  clientSelect.addEventListener("change", () => {
    state.client_id = Number(clientSelect.value);
    state.job_id = "";
    fillJobs();
  });
  jobSelect.addEventListener("change", () => { state.job_id = jobSelect.value; });
  fillJobs();

  const issue = el("input", { type: "date", value: state.issue_date });
  issue.addEventListener("input", () => { state.issue_date = issue.value; });
  const due = el("input", { type: "date", value: state.due_date });
  due.addEventListener("input", () => { state.due_date = due.value; });
  const tax = el("input", { value: state.tax_percent, inputmode: "decimal" });
  tax.addEventListener("input", () => { state.tax_percent = tax.value; paintTotals(); });
  const notes = el("textarea", {});
  notes.value = state.notes;
  notes.addEventListener("input", () => { state.notes = notes.value; });

  const form = el("form", { class: "stack" }, [
    el("div", { class: "grid-2" }, [
      el("label", {}, ["Client", clientSelect]),
      el("label", {}, ["Job", jobSelect]),
    ]),
    el("div", { class: "grid-2" }, [
      el("label", {}, ["Issue date", issue]),
      el("label", {}, ["Due date", due]),
    ]),
    el("label", {}, ["Tax percent", tax]),
    el("div", { class: "toolbar" }, [
      el("button", { class: "btn secondary", type: "button", text: "Add labor", onClick: () => { state.lines.push(blankLine("labor")); paintLines(); paintTotals(); } }),
      el("button", { class: "btn secondary", type: "button", text: "Add materials", onClick: () => { state.lines.push(blankLine("material")); paintLines(); paintTotals(); } }),
    ]),
    linesBox,
    totalsBox,
    el("label", {}, ["Notes", notes]),
    el("div", { class: "toolbar" }, [
      el("button", { class: "btn", type: "submit", text: id ? "Save invoice" : "Create invoice" }),
      linkButton(id ? `/invoices/${id}` : "/invoices", "Cancel", "btn secondary"),
    ]),
  ]);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      client_id: Number(state.client_id),
      job_id: state.job_id || null,
      issue_date: state.issue_date,
      due_date: state.due_date,
      tax_rate_bps: Math.round(Number(state.tax_percent) * 100),
      notes: state.notes,
      lines: state.lines.map((line) => ({
        kind: line.kind,
        description: line.description,
        quantity: Number(line.quantity),
        rate: Number(line.rate),
      })),
    };
    try {
      const saved = await api(id ? `/api/invoices/${id}` : "/api/invoices", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      go(`/invoices/${saved.id}`);
    } catch (error) {
      form.prepend(el("div", { class: "error", text: error.message }));
    }
  });

  paintLines();
  paintTotals();
  app.replaceChildren(
    pageHead(id ? `Edit ${invoice.number}` : "New invoice", "Labor and materials, with quantity, rate, and tax."),
    el("section", { class: "panel" }, [form]),
  );
}

async function renderInvoice(id) {
  const invoice = await api(`/api/invoices/${id}`);
  const actions = [
    el("a", { class: "btn secondary", href: `/invoices/${id}/print`, text: "Printable view" }),
  ];
  if (invoice.status !== "paid") actions.unshift(linkButton(`/invoices/${id}/edit`, "Edit", "btn secondary"));
  if (invoice.status === "draft") {
    actions.push(el("button", { class: "btn", type: "button", text: "Mark sent", onClick: () => setStatus(id, "sent") }));
  }
  if (invoice.status === "sent") {
    actions.push(el("button", { class: "btn", type: "button", text: "Mark paid", onClick: () => setStatus(id, "paid") }));
    actions.push(el("button", { class: "btn secondary", type: "button", text: "Back to draft", onClick: () => setStatus(id, "draft") }));
  }
  if (invoice.status === "paid") {
    actions.push(el("button", { class: "btn secondary", type: "button", text: "Mark sent", onClick: () => setStatus(id, "sent") }));
  }

  app.replaceChildren(
    pageHead(invoice.number, `${invoice.client_name} · ${invoice.status}`, actions),
    el("section", { class: "panel" }, [
      el("p", {}, [badge(invoice.status), ` Issued ${invoice.issue_date}`, invoice.due_date ? ` · Due ${invoice.due_date}` : ""]),
      invoice.job_description ? el("p", { text: invoice.job_description }) : null,
      el("table", {}, [
        el("thead", {}, [el("tr", {}, [
          el("th", { text: "Type" }), el("th", { text: "Description" }), el("th", { class: "num", text: "Qty" }),
          el("th", { class: "num", text: "Rate" }), el("th", { class: "num", text: "Amount" }),
        ])]),
        el("tbody", {}, invoice.lines.map((line) => el("tr", {}, [
          el("td", { text: line.kind === "labor" ? "Labor" : "Materials" }),
          el("td", { text: line.description }),
          el("td", { class: "num", text: qty(line.quantity_milli) }),
          el("td", { class: "num", text: money(line.rate_cents) }),
          el("td", { class: "num", text: money(line.amount_cents) }),
        ]))),
      ]),
      el("div", { class: "totals-box" }, [
        el("div", {}, [el("span", { text: "Subtotal" }), el("span", { text: money(invoice.subtotal_cents) })]),
        el("div", {}, [el("span", { text: `Tax (${(invoice.tax_rate_bps / 100).toFixed(2)}%)` }), el("span", { text: money(invoice.tax_cents) })]),
        el("div", { class: "grand" }, [el("span", { text: "Total" }), el("span", { text: money(invoice.total_cents) })]),
      ]),
      invoice.notes ? el("p", { text: invoice.notes }) : null,
      el("p", {}, [el("a", { href: `/clients/${invoice.client_id}`, "data-link": "1", text: "Open client" })]),
    ]),
  );
}

async function setStatus(id, status) {
  try {
    await api(`/api/invoices/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
    route();
  } catch (error) {
    showError(error);
  }
}

async function renderSettings() {
  const settings = await api("/api/settings");
  const form = el("form", { class: "stack" }, [
    field("Business name", "business_name", settings.business_name, { required: true }),
    el("div", { class: "grid-2" }, [
      field("Phone", "phone", settings.phone),
      field("Email", "email", settings.email, { type: "email" }),
    ]),
    field("Address", "address", settings.address, { tag: "textarea" }),
    el("div", { class: "grid-2" }, [
      field("Default tax percent", "tax_percent", (settings.tax_rate_bps / 100).toString()),
      field("Invoice prefix", "invoice_prefix", settings.invoice_prefix),
    ]),
    el("button", { class: "btn", type: "submit", text: "Save settings" }),
    el("p", { class: "notice", text: "These details print at the top of every invoice." }),
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = readForm(form);
    try {
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          business_name: body.business_name,
          phone: body.phone,
          email: body.email,
          address: body.address,
          tax_rate_bps: Math.round(Number(body.tax_percent) * 100),
          invoice_prefix: body.invoice_prefix,
        }),
      });
      form.prepend(el("p", { class: "notice", text: "Settings saved." }));
    } catch (error) {
      form.prepend(el("div", { class: "error", text: error.message }));
    }
  });
  app.replaceChildren(
    pageHead("Settings", "Your business details and default tax."),
    el("section", { class: "panel" }, [form]),
  );
}

async function route() {
  setNav();
  const path = location.pathname;
  try {
    if (path === "/") return await renderHome();
    if (path === "/clients") return await renderClients();
    if (path === "/clients/new") return await renderClientForm();
    let match = path.match(/^\/clients\/(\d+)\/edit$/);
    if (match) return await renderClientForm(Number(match[1]));
    match = path.match(/^\/clients\/(\d+)$/);
    if (match) return await renderClient(Number(match[1]));
    if (path === "/jobs") return await renderJobs();
    if (path === "/jobs/new") return await renderJobForm();
    match = path.match(/^\/jobs\/(\d+)\/edit$/);
    if (match) return await renderJobForm(Number(match[1]));
    match = path.match(/^\/jobs\/(\d+)$/);
    if (match) return await renderJob(Number(match[1]));
    if (path === "/invoices") return await renderInvoices();
    if (path === "/invoices/new") return await renderInvoiceForm();
    match = path.match(/^\/invoices\/(\d+)\/edit$/);
    if (match) return await renderInvoiceForm(Number(match[1]));
    match = path.match(/^\/invoices\/(\d+)$/);
    if (match) return await renderInvoice(Number(match[1]));
    if (path === "/settings") return await renderSettings();
    app.replaceChildren(pageHead("Not found", "That page is not in this app."), linkButton("/", "Go home"));
  } catch (error) {
    showError(error);
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-link]");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go(link.getAttribute("href"));
});
window.addEventListener("popstate", route);
route();
