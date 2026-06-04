# Nota Gateway — Tatum x Walrus

> Verification and delivery layer for Nota receipts, powered by Tatum's enterprise Sui RPC and Walrus decentralized storage.

**Live:** [nota-gateway.duckdns.org](https://nota-gateway.duckdns.org)

---

## What It Does

Nota Gateway sits between applications and the Walrus/Sui stack, providing:

- **Cryptographic receipt verification** via Tatum's enterprise Sui RPC
- **Fastest blob delivery** by racing multiple Walrus aggregators in parallel
- **In-memory caching** for hot blobs — repeat fetches served instantly
- **Live registry stats** pulled from Sui Mainnet via Tatum
- **Aggregator health monitoring** — automatic failover when nodes go down

---

## API Endpoints

| Method | Endpoint | Description | Powered By |
|--------|----------|-------------|------------|
| GET | `/verify/:receiptId` | Onchain cryptographic proof | Tatum Sui RPC |
| GET | `/receipt/:blobId` | Fetch and cache blob from Walrus | Walrus |
| GET | `/stats` | Live registry stats | Tatum Sui RPC |
| GET | `/fastest` | Race all Walrus aggregators | Walrus |
| GET | `/health` | Service health check | — |

---

## Example

```bash
# Verify a receipt — cryptographic proof from Tatum RPC
curl https://nota-gateway.duckdns.org/verify/4

# Race Walrus aggregators — see which is fastest right now
curl https://nota-gateway.duckdns.org/fastest

# Fetch and cache a blob
curl https://nota-gateway.duckdns.org/receipt/YOUR_BLOB_ID

# Live stats from Sui Mainnet via Tatum
curl https://nota-gateway.duckdns.org/stats
```

---

## Tatum Integration

Nota Gateway uses Tatum's enterprise Sui RPC at `https://sui-mainnet.gateway.tatum.io` for all onchain reads:

- Receipt verification — queries `ReceiptAnchored` events
- Registry stats — reads the `ReceiptRegistry` shared object
- Health checks — confirms RPC availability

Authentication via `x-api-key` header on every request.

---

## Walrus Integration

Four public Walrus aggregators are raced in parallel on every blob fetch:

- `https://aggregator.walrus-mainnet.walrus.space`
- `https://aggregator.walrus.space`
- `https://walrus-aggregator.nodes.guru`
- `https://walrus.globalstake.io`

The fastest response wins. Results are cached for 5 minutes. Response headers include `X-Cache`, `X-Served-By`, and `X-Latency-Ms` for full transparency.

---

## Setup

```bash
npm install

# Copy and fill env
cp .env.example .env

# Start
npm start

# Development
npm run dev
```

## Environment Variables

```bash
TATUM_API_KEY=your_tatum_api_key
RECEIPTS_REGISTRY_ID=0x6444c2d59a489c286d56ee069a61b7634c67ee418cfd6b63b33f67964879125c
RECEIPTS_PACKAGE_ID=0xa307179330cdb147482e13f154a57eeb773138a5f56ba8b16653573ba2e8418e
GATEWAY_PORT=3001
```

---

## Architecture

```
Client
  |
  v
Nota Gateway
  |
  |── /verify/:id  ──→  Tatum Sui RPC  ──→  Sui Mainnet events
  |── /stats       ──→  Tatum Sui RPC  ──→  ReceiptRegistry object
  |── /receipt/:id ──→  Race 4 Walrus aggregators  ──→  fastest wins + cache
  |── /fastest     ──→  Race 4 Walrus aggregators  ──→  latency report
  └── /health      ──→  local
```

---

## Deployed Contracts — Sui Mainnet

| | |
|---|---|
| Package ID | 0xa307179330cdb147482e13f154a57eeb773138a5f56ba8b16653573ba2e8418e |
| Registry ID | 0x6444c2d59a489c286d56ee069a61b7634c67ee418cfd6b63b33f67964879125c |
| Network | Sui Mainnet |

---

## Tatum x Walrus Hackathon 2026

Built by [@syke0x](https://x.com/syke0x)

Part of the **Nota** ecosystem — permanent onchain receipts for every Sui transaction.

- Nota: [notawal.duckdns.org](https://notawal.duckdns.org)
- Gateway: [nota-gateway.duckdns.org](https://nota-gateway.duckdns.org)
- GitHub: [github.com/davieslennox0/nota-gateway](https://github.com/davieslennox0/nota-gateway)
