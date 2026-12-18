import { collectorNumber } from '../shared/card-code.js';
import { sets } from './sets.js';

const supportedSets = new Set(sets.map(set => set.code));
const finishes = ['normal', 'foil'];
const metrics = { listedMedian: 'mid', market: 'market', low: 'low', high: 'high', directLow: 'directLow' };
const timeZone = 'America/Argentina/Buenos_Aires';
const local = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const day = 86_400_000;

function priceSlot(now) {
  const { year, month, day: date, hour } = Object.fromEntries(local.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${year}-${month}-${date}/${Number(hour) < 12 ? '00' : '12'}`;
}

function toCents(value) {
  return Number.isFinite(value) && value >= 0 && value <= 999999.99 ? Math.round(value * 100) : null;
}

function catalogRows(body) {
  const cards = body.cards?.filter(card => supportedSets.has(card.set?.toUpperCase()));
  if (!cards?.length) throw new Error('Invalid RiftHunt catalog');
  return cards.map(card => ({
    id: card.printing_id, setCode: card.set.toUpperCase(), name: card.name?.trim().slice(0, 120),
    printed: card.collector_number ?? card.riftboundId?.split('-')[1],
    tcgId: card.tcgId, finishes: finishes.filter(finish => card.finishes?.includes(finish)),
  })).filter(card => card.id && card.name);
}

function priceRows(body) {
  if (body.source !== 'tcgplayer' || body.currency !== 'USD' || !body.prices?.length) throw new Error('Invalid RiftHunt prices');
  return body.prices.map(row => {
    const observed = Date.parse(row.updatedAt);
    return {
      id: row.printing_id, printed: row.collector, tcgId: row.tcgId,
      timestamp: Number.isFinite(observed) ? observed : null,
      prices: Object.fromEntries(finishes.flatMap(finish => {
        const source = row.finishes?.[finish];
        if (!source) return [];
        const prices = Object.fromEntries(Object.entries(metrics).map(([metric, field]) => [metric, toCents(source[field])]));
        return [[finish, prices]];
      })),
    };
  }).filter(row => row.id && row.tcgId);
}

function printedName(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function indexCatalog({ catalog, prices }) {
  const index = new Map();
  const byId = new Map(prices?.rows.map(row => [row.id, row]));
  for (const card of catalog?.rows ?? []) {
    const row = byId.get(card.id);
    const number = collectorNumber(card.setCode, row?.printed ?? card.printed);
    if (!number) continue;
    const matchedProduct = row && String(row.tcgId) === String(card.tcgId);
    const quotes = matchedProduct ? card.finishes.filter(finish => row.prices[finish]).map(finish => ({
      language: 'EN', finish, source: 'rifthunt', timestamp: row.timestamp, ...row.prices[finish],
    })) : [];
    const key = `${card.setCode}-${number}`;
    const entries = index.get(key) ?? [];
    entries.push({ id: card.id, name: card.name, prices: quotes });
    index.set(key, entries);
  }
  return index;
}

export function createRiftHunt({ store, request = fetch, clock = Date.now }) {
  let snapshot = store.readRiftHunt() ?? {};
  let index = indexCatalog(snapshot);
  let lastSlot = snapshot.slot;

  async function fetchFeed(feed, previous, readRows, now) {
    const headers = { 'User-Agent': 'MyRiftBox/0.1 (https://github.com/Atahualpa011/myriftbox)' };
    if (previous?.etag) headers['If-None-Match'] = previous.etag;
    if (previous?.modified) headers['If-Modified-Since'] = previous.modified;
    const reply = await request(`https://api.rifthunt.com/bulk/${feed}`, {
      headers, redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (reply.status === 304 && previous) return { ...previous, checkedAt: now };
    if (!reply.ok) throw new Error(`RiftHunt ${feed}: ${reply.status}`);
    const rows = readRows(await reply.json());
    if (!rows.length) throw new Error(`Empty RiftHunt ${feed}`);
    return { checkedAt: now, etag: reply.headers.get('etag'), modified: reply.headers.get('last-modified'), rows };
  }

  async function refresh() {
    const now = clock();
    const slot = priceSlot(now);
    if (slot === lastSlot) return;
    lastSlot = slot;

    let { catalog, prices } = snapshot;
    let status = 'ok';
    if (!catalog || now - catalog.checkedAt >= day) {
      try {
        catalog = await fetchFeed('cards', catalog, catalogRows, now);
      } catch {
        status = 'partial';
      }
    }
    try {
      prices = await fetchFeed('prices', prices, priceRows, now);
    } catch {
      status = 'failed';
    }

    const next = { slot, status, catalog, prices };
    const nextIndex = indexCatalog(next);
    store.writeRiftHunt(next);
    snapshot = next;
    index = nextIndex;
    if (status !== 'ok') console.warn(`RiftHunt sync ${status}. Kept the available snapshots.`);
  }

  function lookup(setCode, number) {
    const candidates = index.get(`${setCode}-${number}`) ?? [];
    return { state: candidates.length ? 'available' : snapshot.catalog ? 'missing' : 'unavailable', candidates };
  }

  function searchName(name) {
    const key = printedName(name);
    if (key.length < 3) return [];
    const exact = [];
    const withNoise = [];
    for (const [code, candidates] of index) {
      const [setCode, number] = code.split('-');
      for (const card of candidates) {
        const title = card.name.replace(/\s+\([^)]*\)$/, '');
        const aliases = [title, ...title.split(',').slice(1)].map(printedName);
        const result = { setCode, number, name: card.name };
        if (aliases.includes(key)) exact.push(result);
        else if (aliases.some(alias => alias.length >= 8 && key.length - alias.length <= 2
          && (key.startsWith(alias) || key.endsWith(alias)))) withNoise.push(result);
      }
    }
    return [...new Map((exact.length ? exact : withNoise).map(card => [card.setCode + '-' + card.number, card])).values()];
  }

  function price(card) {
    const { candidates } = lookup(card.setCode, card.number);
    const matches = candidates.flatMap(candidate => candidate.prices.filter(quote => quote.language === card.language && quote.finish === card.finish));
    return matches.length === 1 ? matches[0] : null;
  }

  function start() {
    const sync = () => void refresh().catch(error => console.error('Could not save RiftHunt prices', error.code ?? error.name));
    sync();
    return setInterval(sync, 30_000).unref();
  }

  return { lookup, searchName, price, refresh, start };
}
