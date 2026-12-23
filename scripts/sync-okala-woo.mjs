#!/usr/bin/env node
/**
 * Standalone Okala -> WooCommerce regular price & stock status sync script.
 * Zero external dependencies (requires Node.js 20+).
 *
 * Modes:
 *   - node scripts/sync-okala-woo.mjs --probe
 *       Checks if this runner IP can reach Okala branch API (no WooCommerce secrets needed).
 *   - DRY_RUN=true node scripts/sync-okala-woo.mjs
 *       Reads WooCommerce SKUs + live Okala branch data and logs diffs without modifying WooCommerce.
 *   - node scripts/sync-okala-woo.mjs
 *       Updates only changed products in WooCommerce (keeps manage_stock: false, stock_quantity: null).
 */

const OKALA_BASE = 'https://apigateway.okala.com/api';
const OKALA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
  source: 'okala',
  'ui-version': '2.0',
  Origin: 'https://www.okala.com',
  Referer: 'https://www.okala.com/',
};

function parseBool(value, defaultValue) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return defaultValue;
  }
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function parseNumber(value, defaultValue) {
  const n = Number(value);
  return Number.isFinite(n) ? n : defaultValue;
}

function extractOkalaId(sku) {
  const match = String(sku || '').trim().match(/^(?:ZBL|OKL)-(\d+)$/i);
  return match ? match[1] : null;
}

function normalizeSiteUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('WOO_SITE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('WOO_SITE_URL must start with https:// or http://.');
  }
  return trimmed;
}

async function fetchJsonWithRetry(url, options = {}, timeoutMs = 12000, retries = 1) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) {
        if (response.status >= 500 && attempt < retries) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }
        return { ok: false, status: response.status, text, json: null };
      }
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, status: response.status, text: 'Invalid JSON response', json: null };
      }
      return { ok: true, status: response.status, text, json };
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
    }
  }
  return {
    ok: false,
    status: 0,
    text: lastError instanceof Error ? lastError.message : 'Network error',
    json: null,
  };
}

async function runProbe(storeId) {
  console.log(`[PROBE] Testing Okala connectivity for branch ${storeId}...`);
  const listUrl = `${OKALA_BASE}/unicorn/v2/products/store/${storeId}?cId=1467`;
  const listRes = await fetchJsonWithRetry(listUrl, { headers: OKALA_HEADERS }, 15000, 1);

  if (!listRes.ok) {
    console.error(`[PROBE FAILED] Branch listing endpoint returned HTTP ${listRes.status}: ${listRes.text.slice(0, 240)}`);
    process.exitCode = 1;
    return;
  }

  const items = Array.isArray(listRes.json?.data) ? listRes.json.data : [];

  console.log(`[PROBE OK] Branch listing HTTP ${listRes.status} — returned ${items.length} item(s) in category 1467.`);

  const sampleId = items[0]?.id ?? null;

  if (!sampleId) {
    console.warn('[PROBE NOTE] Listing succeeded, but no sample product ID found to check PDP.');
    return;
  }

  const pdpUrl = `${OKALA_BASE}/Unicorn/v1/catalog/pdp?pId=${sampleId}&sId=${storeId}`;
  const pdpRes = await fetchJsonWithRetry(pdpUrl, { headers: OKALA_HEADERS }, 15000, 1);

  if (!pdpRes.ok) {
    console.error(`[PROBE FAILED] PDP endpoint returned HTTP ${pdpRes.status}: ${pdpRes.text.slice(0, 240)}`);
    process.exitCode = 1;
    return;
  }

  const d = pdpRes.json || {};
  const priceRial = typeof d.price === 'number' ? Math.round(d.price) : 0;
  const qty = typeof d.quantity === 'number' ? Math.max(0, Math.round(d.quantity)) : 0;
  const isAvailable = Boolean(d.hasQuantity) || qty > 0 || Number(d.supplyStatus) === 1;
  console.log(
    `[PROBE OK] PDP HTTP ${pdpRes.status} — productId=${sampleId}, price=${priceRial} Rial (${Math.round(priceRial / 10)} Toman), qty=${qty}, inStock=${isAvailable}`
  );
  console.log('[PROBE PASSED] This cloud IP can safely reach Okala branch ' + storeId + '.');
}

async function fetchAllWooProducts(siteUrl, authHeader) {
  const products = [];
  for (let page = 1; page <= 200; page++) {
    const url = `${siteUrl}/wp-json/wc/v3/products?per_page=100&page=${page}&status=any&_fields=id,sku,regular_price,stock_status,manage_stock`;
    const res = await fetchJsonWithRetry(
      url,
      {
        method: 'GET',
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
        },
      },
      30000,
      2
    );

    if (!res.ok) {
      throw new Error(`WooCommerce product list failed at page ${page} (HTTP ${res.status}): ${res.text.slice(0, 200)}`);
    }

    const batch = Array.isArray(res.json) ? res.json : [];
    if (batch.length === 0) break;

    for (const p of batch) {
      const okalaId = extractOkalaId(p?.sku);
      if (!okalaId || typeof p?.id !== 'number') continue;
      products.push({
        id: p.id,
        sku: String(p.sku).trim(),
        okalaId,
        regularPrice: String(p.regular_price ?? '').trim(),
        stockStatus: String(p.stock_status ?? '').trim().toLowerCase(),
        manageStock: Boolean(p.manage_stock),
      });
    }

    if (batch.length < 100) break;
  }
  return products;
}

async function fetchOkalaProduct(okalaId, storeId) {
  const url = `${OKALA_BASE}/Unicorn/v1/catalog/pdp?pId=${okalaId}&sId=${storeId}`;
  const res = await fetchJsonWithRetry(url, { headers: OKALA_HEADERS }, 10000, 1);

  if (!res.ok) {
    return { ok: false, blocked: res.status === 403 || res.status === 429, status: res.status };
  }

  const data = res.json;
  if (!data || typeof data !== 'object') {
    return { ok: false, blocked: false, status: res.status };
  }

  // Use ONLY regular price (`price`), ignoring discounted `okPrice`
  const rawRegularRial = typeof data.price === 'number' ? Math.round(data.price) : 0;
  const rawQty = typeof data.quantity === 'number' ? Math.max(0, Math.round(data.quantity)) : 0;
  const isAvailable = Boolean(data.hasQuantity) || rawQty > 0 || Number(data.supplyStatus) === 1;

  return {
    ok: true,
    blocked: false,
    status: res.status,
    regularPriceRial: rawRegularRial,
    inStock: isAvailable,
    quantity: rawQty,
  };
}

async function pushWooUpdates(siteUrl, authHeader, updates, chunkSize = 50) {
  let updatedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < updates.length; i += chunkSize) {
    const chunk = updates.slice(i, i + chunkSize);
    const endpoint = `${siteUrl}/wp-json/wc/v3/products/batch`;
    const res = await fetchJsonWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ update: chunk }),
      },
      45000,
      2
    );

    if (!res.ok) {
      failedCount += chunk.length;
      console.error(`[WOO BATCH ERROR] Chunk ${i + 1}-${i + chunk.length}: HTTP ${res.status} — ${res.text.slice(0, 200)}`);
      continue;
    }

    const updatedArr = Array.isArray(res.json?.update) ? res.json.update : [];
    for (const item of updatedArr) {
      if (item?.error) failedCount++;
      else updatedCount++;
    }
  }

  return { updatedCount, failedCount };
}

async function main() {
  const args = process.argv.slice(2);
  const isProbe = args.includes('--probe') || String(process.env.SYNC_MODE || '').toLowerCase() === 'probe';
  const storeId = Math.max(1, Math.round(parseNumber(process.env.OKALA_STORE_ID, 2389)));

  if (isProbe) {
    await runProbe(storeId);
    return;
  }

  const dryRun =
    args.includes('--dry-run') ||
    parseBool(process.env.DRY_RUN, false) ||
    String(process.env.SYNC_MODE || '').toLowerCase() === 'dry_run';

  const siteUrl = normalizeSiteUrl(process.env.WOO_SITE_URL);
  const consumerKey = String(process.env.WOO_CONSUMER_KEY || '').trim();
  const consumerSecret = String(process.env.WOO_CONSUMER_SECRET || '').trim();

  if (!siteUrl || !consumerKey || !consumerSecret) {
    console.error(
      '[CONFIG ERROR] Missing required secrets: WOO_SITE_URL, WOO_CONSUMER_KEY, WOO_CONSUMER_SECRET.'
    );
    console.error('Add them in GitHub Repository -> Settings -> Secrets and variables -> Actions.');
    process.exit(1);
  }

  const convertRialToToman = parseBool(process.env.CONVERT_RIAL_TO_TOMAN, true);
  const roundToThousand = parseBool(process.env.ROUND_TO_THOUSAND, false);
  const syncStock = parseBool(process.env.SYNC_STOCK, true);
  const markupPercent = parseNumber(process.env.PRICE_MARKUP_PERCENT, 0);
  const markupFactor = 1 + markupPercent / 100;

  const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

  console.log(
    `[START] Mode=${dryRun ? 'DRY_RUN' : 'SYNC'} | Store=${storeId} | SyncStock=${syncStock} | RialToToman=${convertRialToToman} | Markup=${markupPercent}% | Round1000=${roundToThousand}`
  );

  // Fast fail check against Okala before pulling all products from WooCommerce
  const preCheck = await fetchJsonWithRetry(
    `${OKALA_BASE}/unicorn/v2/products/store/${storeId}?cId=1467`,
    { headers: OKALA_HEADERS },
    15000,
    1
  );
  if (!preCheck.ok) {
    console.error(
      `[ABORT] Cannot reach Okala branch ${storeId} from this IP (HTTP ${preCheck.status}): ${preCheck.text.slice(0, 200)}`
    );
    process.exit(1);
  }

  const wooProducts = await fetchAllWooProducts(siteUrl, authHeader);
  console.log(`[WOO] Found ${wooProducts.length} product(s) with ZBL/OKL SKU.`);
  if (wooProducts.length === 0) {
    console.log('[DONE] Nothing to sync.');
    return;
  }

  const updates = [];
  let checked = 0;
  let unchanged = 0;
  let failedLookups = 0;
  let blockedLookups = 0;
  let consecutiveFailures = 0;
  let abortedForBlock = false;
  let cursor = 0;
  const concurrency = 5;

  const worker = async () => {
    while (cursor < wooProducts.length && !abortedForBlock) {
      const item = wooProducts[cursor++];
      const live = await fetchOkalaProduct(item.okalaId, storeId);
      checked++;

      if (!live.ok) {
        failedLookups++;
        if (live.blocked) blockedLookups++;
        consecutiveFailures++;
        if (consecutiveFailures >= 15 && failedLookups === consecutiveFailures) {
          abortedForBlock = true;
          console.error(
            `[ABORT] First ${consecutiveFailures} Okala requests all failed (HTTP ${live.status}). Stopping to protect WooCommerce stock.`
          );
          return;
        }
        continue;
      }

      consecutiveFailures = 0;

      // Never overwrite price when Okala returns 0
      let nextPriceStr = item.regularPrice;
      if (live.regularPriceRial > 0) {
        let computed = convertRialToToman
          ? Math.round(live.regularPriceRial / 10)
          : live.regularPriceRial;
        if (markupPercent !== 0) {
          computed = Math.max(0, Math.round(computed * markupFactor));
        }
        if (roundToThousand) {
          computed = Math.round(computed / 1000) * 1000;
        }
        if (computed > 0) {
          nextPriceStr = String(computed);
        }
      }

      const nextStockStatus = live.inStock ? 'instock' : 'outofstock';
      const priceChanged = nextPriceStr !== item.regularPrice && Number(nextPriceStr) > 0;
      const stockChanged =
        syncStock && (nextStockStatus !== item.stockStatus || item.manageStock);

      if (!priceChanged && !stockChanged) {
        unchanged++;
        continue;
      }

      const payload = { id: item.id };
      if (priceChanged) {
        payload.regular_price = nextPriceStr;
      }
      if (syncStock && (nextStockStatus !== item.stockStatus || item.manageStock)) {
        payload.manage_stock = false;
        payload.stock_quantity = null;
        payload.stock_status = nextStockStatus;
      }
      updates.push({
        sku: item.sku,
        oldPrice: item.regularPrice,
        oldStock: item.stockStatus,
        payload,
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, wooProducts.length) }, () => worker()));

  if (abortedForBlock) {
    process.exit(1);
  }

  console.log(
    `[DIFF] Checked=${checked} | ToUpdate=${updates.length} | Unchanged=${unchanged} | FailedLookups=${failedLookups} (blocked=${blockedLookups})`
  );

  if (updates.length > 0) {
    console.log('[SAMPLE] First 5 pending changes:');
    for (const u of updates.slice(0, 5)) {
      console.log(
        `  - ${u.sku}: price ${u.oldPrice || '0'} -> ${u.payload.regular_price ?? '(same)'} | stock ${u.oldStock} -> ${u.payload.stock_status ?? '(same)'}`
      );
    }
  }

  if (dryRun) {
    console.log('[DONE] Dry run complete — no changes written to WooCommerce.');
    return;
  }

  if (updates.length === 0) {
    console.log('[DONE] All products are already up to date.');
    return;
  }

  const { updatedCount, failedCount } = await pushWooUpdates(
    siteUrl,
    authHeader,
    updates.map((u) => u.payload),
    50
  );

  console.log(`[DONE] WooCommerce updated=${updatedCount}, failed=${failedCount}.`);
  if (failedCount > 0 && updatedCount === 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL]', err instanceof Error ? err.message : err);
  process.exit(1);
});
