import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.GATEWAY_PORT ?? 3001;

// ─── Config ───────────────────────────────────────────────────────────────────
const TATUM_RPC     = 'https://sui-mainnet.gateway.tatum.io';
const TATUM_KEY     = process.env.TATUM_API_KEY ?? '';
const REGISTRY_ID   = process.env.RECEIPTS_REGISTRY_ID ?? '';
const PACKAGE_ID    = process.env.RECEIPTS_PACKAGE_ID ?? '';

const WALRUS_AGGREGATORS = [
  'https://aggregator.walrus.space',
  'https://aggregator.walrus-mainnet.walrus.space',
  'https://walrus-aggregator.nodes.guru',
  'https://walrus.globalstake.io',
];

// ─── Cache ────────────────────────────────────────────────────────────────────
const blobCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// ─── Helpers ──────────────────────────────────────────────────────────────────
async function tatumRpc(method, params = []) {
  const res = await fetch(TATUM_RPC, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': TATUM_KEY,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.result;
}

function bytesToStr(arr) {
  if (!arr || !Array.isArray(arr)) return arr ?? '—';
  try { return new TextDecoder().decode(new Uint8Array(arr)); } catch { return '—'; }
}

// ─── CORS ─────────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');
  next();
});

app.use(express.static(path.join(__dirname, '../public')));

// ─── GET /stats ───────────────────────────────────────────────────────────────
app.get('/stats', async (req, res) => {
  try {
    const result = await tatumRpc('sui_getObject', [
      REGISTRY_ID,
      { showContent: true },
    ]);
    const fields = result?.data?.content?.fields ?? {};
    res.json({
      ok: true,
      powered_by: 'Tatum Sui RPC',
      rpc: TATUM_RPC,
      data: {
        total_receipts:  Number(fields.total_receipts  ?? 0),
        total_protocols: Number(fields.total_protocols ?? 0),
        registry_id:     REGISTRY_ID,
        package_id:      PACKAGE_ID,
        network:         'Sui Mainnet',
      },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── GET /verify/:receiptId ───────────────────────────────────────────────────
app.get('/verify/:receiptId', async (req, res) => {
  try {
    const { receiptId } = req.params;

    // Query ReceiptAnchored events for this receipt ID
    const result = await tatumRpc('suix_queryEvents', [
      { MoveEventType: `${PACKAGE_ID}::receipts::ReceiptAnchored` },
      null,
      50,
      true,
    ]);

    const events = result?.data ?? [];
    const event  = events.find(e => String(e.parsedJson?.receipt_id) === String(receiptId));

    if (!event) {
      return res.status(404).json({
        ok:         false,
        receipt_id: receiptId,
        verified:   false,
        error:      'Receipt not found onchain',
        powered_by: 'Tatum Sui RPC',
      });
    }

    const f = event.parsedJson ?? {};
    res.json({
      ok:          true,
      verified:    true,
      powered_by:  'Tatum Sui RPC',
      rpc:         TATUM_RPC,
      proof: {
        receipt_id:  Number(f.receipt_id),
        protocol:    f.protocol,
        action:      bytesToStr(f.action),
        asset:       bytesToStr(f.asset),
        amount:      Number(f.amount ?? 0),
        namespace:   bytesToStr(f.namespace),
        blob_id:     bytesToStr(f.blob_id),
        tx_hash:     bytesToStr(f.tx_hash),
        timestamp:   Number(f.timestamp ?? 0),
        issued_at:   new Date(Number(f.timestamp ?? 0)).toISOString(),
        event_seq:   event.id?.eventSeq,
        tx_digest:   event.id?.txDigest,
        checkpoint:  event.checkpoint,
      },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, powered_by: 'Tatum Sui RPC' });
  }
});

// ─── GET /receipt/:blobId ─────────────────────────────────────────────────────
app.get('/receipt/:blobId', async (req, res) => {
  const { blobId } = req.params;

  // Check cache
  const cached = blobCache.get(blobId);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    res.setHeader('X-Cache', 'HIT');
    res.setHeader('X-Cached-At', new Date(cached.ts).toISOString());
    return res.json({ ok: true, cached: true, data: cached.data });
  }

  // Race aggregators
  try {
    const controllers = WALRUS_AGGREGATORS.map(() => new AbortController());
    const promises = WALRUS_AGGREGATORS.map(async (agg, i) => {
      const start = Date.now();
      const r = await fetch(`${agg}/v1/blobs/${blobId}`, {
        signal: controllers[i].signal,
      });
      if (!r.ok) throw new Error(`${r.status}`);
      const data = await r.json();
      return { data, latency: Date.now() - start, aggregator: agg };
    });

    const result = await Promise.any(promises);

    // Cancel remaining
    controllers.forEach(c => c.abort());

    // Cache it
    blobCache.set(blobId, { data: result.data, ts: Date.now() });

    res.setHeader('X-Cache', 'MISS');
    res.setHeader('X-Served-By', result.aggregator);
    res.setHeader('X-Latency-Ms', String(result.latency));
    res.json({
      ok:         true,
      cached:     false,
      latency_ms: result.latency,
      served_by:  result.aggregator,
      data:       result.data,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to fetch blob from all aggregators' });
  }
});

// ─── GET /fastest ─────────────────────────────────────────────────────────────
app.get('/fastest', async (req, res) => {
  const TEST_BLOB = 'lOkowvjr-tKj1N8oiQiBSbkNZjQkScrXKircwEW0DCg'; // Tatum's example blob

  const results = await Promise.allSettled(
    WALRUS_AGGREGATORS.map(async (agg) => {
      const start = Date.now();
      const r = await fetch(`${agg}/v1/blobs/${TEST_BLOB}`, {
        signal: AbortSignal.timeout(5000),
      });
      const latency = Date.now() - start;
      return { aggregator: agg, latency, status: r.status, ok: r.ok };
    })
  );

  const data = results.map((r, i) => ({
    aggregator: WALRUS_AGGREGATORS[i],
    latency_ms: r.status === 'fulfilled' ? r.value.latency : null,
    ok:         r.status === 'fulfilled' ? r.value.ok : false,
    error:      r.status === 'rejected'  ? r.reason?.message : null,
  }));

  const fastest = data
    .filter(d => d.ok)
    .sort((a, b) => a.latency_ms - b.latency_ms)[0] ?? null;

  res.json({
    ok:      true,
    fastest,
    all:     data,
    test_blob: TEST_BLOB,
    note:    'Uses Tatum published example blob for latency testing',
  });
});

// ─── GET /health ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    ok:         true,
    service:    'Nota Gateway',
    powered_by: 'Tatum x Walrus',
    uptime:     process.uptime(),
    cache_size: blobCache.size,
  });
});

app.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════════╗`);
  console.log(`║   Nota Gateway — Tatum x Walrus      ║`);
  console.log(`╚══════════════════════════════════════╝`);
  console.log(`\n  http://localhost:${PORT}`);
  console.log(`  Tatum RPC: ${TATUM_RPC}`);
  console.log(`  Registry:  ${REGISTRY_ID.slice(0,20)}...`);
  console.log(`  Aggregators: ${WALRUS_AGGREGATORS.length} nodes\n`);
});
