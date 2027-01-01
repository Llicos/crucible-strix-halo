# Handyman invoices

A small self-hosted app for a handyman business. It keeps clients, jobs, and invoices on this machine, and it prints a clean invoice.

The rest of this repository is the Crucible inference engine. This folder is separate. Start from the [repository README](../README.md) if you came here for the engine.

## What it stores

- Clients: name, phone, email, address, and notes.
- Jobs linked to a client: address, description, and status (`scheduled`, `in_progress`, `done`, `cancelled`).
- Invoices with labor and materials lines, quantity, rate, tax, and totals.
- Invoice status: `draft`, `sent`, or `paid`.
- Business name, phone, email, address, default tax, and invoice prefix.

Data lives in a SQLite file. Nothing is sent to an outside service.

## Run it locally

Use Node.js 22.5 or newer. The app uses the built-in SQLite module, so there is no install step.

```sh
cd handyman-invoice
npm start
```

Open `http://127.0.0.1:3000`.

The server listens on `127.0.0.1` and port `3000` by default. Change those with the `HOST` and `PORT` environment variables. Put the database somewhere else with `HANDYMAN_DATA_DIR`. The default folder is `handyman-invoice/data/`, and that folder is not committed.

```sh
HOST=127.0.0.1 PORT=3000 HANDYMAN_DATA_DIR="$PWD/data" npm start
```

Stop the process with Ctrl+C. Starting it again reopens the same database.

## Self-host it

Run the same `npm start` command on the machine that should keep the records. Keep `HOST` on `127.0.0.1` when a reverse proxy on that machine is the only thing that should reach the app. Set `HOST` to the address you intend to serve only after you have decided who can open that port.

To keep it running, use your process manager or a user service that starts `node server.mjs` in this folder and restarts it if it exits. Back up the SQLite file in the data directory. Copying that file is enough to move the records to another machine.

A paid invoice stays locked until you mark it sent again. Draft and sent invoices can be edited.

## Tests

```sh
cd handyman-invoice
npm test
```
