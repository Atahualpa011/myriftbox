import { collectorNumber } from '../shared/card-code.js';
import { catalogSets, sets } from './sets.js';

const supportedSets = new Set(catalogSets.map(set => set.code));
const baseCodes = new Set(sets.map(set => set.code));
const setsByTotal = new Map(sets.map(set => [set.total, set.code]));
const finishes = ['normal', 'foil'];
const catalogVersion = 5;
const metrics = { listedMedian: 'mid', market: 'market', low: 'low', high: 'high', directLow: 'directLow' };
const timeZone = 'America/Argentina/Buenos_Aires';
const local = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const day = 86_400_000;

export function priceSlot(now) {
  const { year, month, day: date, hour } = Object.fromEntries(local.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${year}-${month}-${date}/${Number(hour) < 12 ? '00' : '12'}`;
}

function toCents(value) {
  return Number.isFinite(value) && value >= 0 && value <= 999999.99 ? Math.round(value * 100) : null;
}

export function catalogRows(body) {
  const cards = body.cards?.filter(card => supportedSets.has(card.set?.toUpperCase()));
  if (!cards?.length) throw new Error('Invalid RiftHunt catalog');
  return cards.map(card => {
    const [, printed, ...suffix] = card.riftboundId?.split('-') ?? [];
    const total = Number(suffix.at(-1)) || null;
    return {
      id: card.printing_id, setCode: card.set.toUpperCase(), name: card.name?.trim().slice(0, 120),
      printed: card.collector_number ?? (suffix.includes('star') && printed ? `${printed}*` : printed),
      total, variant: card.variant, tcgId: card.tcgId,
      oracleId: card.oracle_id, type: card.type, cleanName: card.cleanName, rarity: card.rarity,
      imageUrl: typeof card.imgUrl === 'string' ? card.imgUrl : undefined, landscape: card.orientation === 'landscape',
      finishes: finishes.filter(finish => card.finishes?.includes(finish)),
    };
  }).filter(card => card.id && card.name);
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

function editDistance(first, second) {
  let previous = Array.from({ length: second.length + 1 }, (_unused, column) => column);
  for (let i = 0; i < first.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < second.length; j++) {
      row.push(Math.min(previous[j + 1] + 1, row[j] + 1, previous[j] + Number(first[i] !== second[j])));
    }
    previous = row;
  }
  return previous[second.length];
}

function closeName(key, alias) {
  const tolerance = Math.min(3, Math.floor(alias.length * .28));
  if (alias.length < 10 || Math.abs(key.length - alias.length) > tolerance
    || (!key.startsWith(alias.slice(0, 3)) && !key.endsWith(alias.slice(-3)))) return Infinity;
  const distance = editDistance(key, alias);
  return distance <= tolerance ? distance : Infinity;
}

function editionOf(card) {
  const suffix = card.name.match(/\((top\s+8|champion|launch exclusive|metal)\)\s*$/i)?.[1].toLowerCase();
  if (suffix) return { 'top 8': 'top8', champion: 'champion', metal: 'metal', 'launch exclusive': 'launch' }[suffix];
  return baseCodes.has(card.setCode) ? card.variant || 'standard' : 'promo';
}

function indexCatalog({ catalog, prices }) {
  const index = new Map();
  const aliases = new Map();
  const artwork = new Map();
  const byId = new Map(prices?.rows.map(row => [row.id, row]));
  for (const card of catalog?.rows ?? []) {
    const row = byId.get(card.id);
    const number = collectorNumber(card.setCode, row?.printed ?? card.printed);
    if (!number) continue;
    if (card.imageUrl) artwork.set(card.id, { imageUrl: card.imageUrl, landscape: card.landscape });
    const matchedProduct = row && String(row.tcgId) === String(card.tcgId);
    const quotes = matchedProduct ? card.finishes.filter(finish => row.prices[finish]).map(finish => ({
      language: 'EN', finish, source: 'rifthunt', timestamp: row.timestamp, ...row.prices[finish],
    })) : [];
    const key = `${card.setCode}-${number}`;
    const entries = index.get(key) ?? [];
    const sourceSet = !baseCodes.has(card.setCode) ? setsByTotal.get(card.total) : undefined;
    const candidate = {
      id: card.id, name: card.name, setCode: card.setCode, number, total: card.total,
      oracleId: card.oracleId, type: card.type, cleanName: card.cleanName, rarity: card.rarity,
      edition: editionOf(card), sourceSet, promo: !baseCodes.has(card.setCode), finishes: card.finishes,
      prices: quotes,
    };
    entries.push(candidate);
    index.set(key, entries);
    if (sourceSet) {
      const alias = `${sourceSet}-${number}`;
      const group = aliases.get(alias) ?? [];
      group.push(candidate);
      aliases.set(alias, group);
    }
  }
  return { index, aliases, artwork };
}

export function createRiftHunt({ store, request = fetch, clock = Date.now }) {
  let snapshot = store.readRiftHunt() ?? {};
  let catalogIndex = indexCatalog(snapshot);
  let lastSlot = snapshot.slot;
  let attemptedUpgrade = false;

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
    const newSlot = slot !== lastSlot;
    const upgrade = Boolean(snapshot.catalog && snapshot.catalog.version !== catalogVersion);
    if (!newSlot && (!upgrade || attemptedUpgrade)) return;
    if (upgrade) attemptedUpgrade = true;
    lastSlot = slot;

    let { catalog, prices } = snapshot;
    let status = newSlot ? 'ok' : snapshot.status;
    if (!catalog || upgrade || now - catalog.checkedAt >= day) {
      try {
        const current = catalog?.version === catalogVersion ? catalog : undefined;
        catalog = { ...await fetchFeed('cards', current, catalogRows, now), version: catalogVersion };
      } catch {
        status = 'partial';
      }
    }
    if (newSlot) {
      try {
        prices = await fetchFeed('prices', prices, priceRows, now);
      } catch {
        status = 'failed';
      }
    }

    const next = { slot, status, catalog, prices };
    const nextIndex = indexCatalog(next);
    store.writeRiftHunt(next);
    snapshot = next;
    catalogIndex = nextIndex;
    if (status !== 'ok') console.warn(`RiftHunt sync ${status}. Kept the available snapshots.`);
  }

  function lookup(setCode, number) {
    const candidates = catalogIndex.index.get(`${setCode}-${number}`) ?? [];
    return { state: candidates.length ? 'available' : snapshot.catalog ? 'missing' : 'unavailable', candidates };
  }

  function scan(setCode, number, total) {
    const direct = lookup(setCode, number);
    const variants = catalogIndex.aliases.get(`${setCode}-${number}`) ?? [];
    const candidates = [...direct.candidates, ...variants].filter(card => !total || !card.total || card.total === total);
    return { state: candidates.length ? 'available' : snapshot.catalog ? 'missing' : 'unavailable', candidates };
  }

  function searchName(name, setCode) {
    const key = printedName(name);
    if (key.length < 3) return [];
    const exact = [];
    const withNoise = [];
    const close = [];
    let closest = Infinity;
    for (const candidates of catalogIndex.index.values()) {
      for (const card of candidates) {
        if (setCode && (card.sourceSet ?? card.setCode) !== setCode) continue;
        const title = card.name.replace(/\s+\([^)]*\)$/, '');
        const aliases = [title, ...title.split(',').slice(1)].map(printedName);
        const result = { setCode: card.sourceSet ?? card.setCode, number: card.number, name: card.name };
        if (aliases.includes(key)) exact.push(result);
        else if (title.length >= 8 && key.length - aliases[0].length <= 5 && key.includes(aliases[0])) withNoise.push(result);
        else {
          const distance = Math.min(...aliases.map(alias => closeName(key, alias)));
          if (distance < closest) {
            closest = distance;
            close.length = 0;
          }
          if (Number.isFinite(distance) && distance === closest) close.push(result);
        }
      }
    }
    const matches = setCode ? [...exact, ...withNoise, ...close] : exact.length ? exact : withNoise.length ? withNoise : close;
    return [...new Map(matches.map(card => [`${card.setCode}-${card.number}`, card])).values()];
  }

  function price(card) {
    const { candidates } = lookup(card.setCode, card.number);
    const printing = card.printingId ? candidates.find(candidate => candidate.id === card.printingId)
      : candidates.length === 1 && baseCodes.has(card.setCode) ? candidates[0] : null;
    return printing?.prices.find(quote => quote.language === card.language && quote.finish === card.finish) ?? null;
  }

  function artPrinting(card) {
    const { candidates } = lookup(card.setCode, card.number);
    // Some older inventory rows predate printing IDs. Use the same code and name if possible.
    const sameName = candidates.filter(candidate => printedName(candidate.name) === printedName(card.name));
    if (sameName.length === 1) return sameName[0].id;
    return candidates.length === 1 ? candidates[0].id : null;
  }

  function start() {
    const sync = () => void refresh().catch(error => console.error('Could not save RiftHunt prices', error.code ?? error.name));
    sync();
    return setInterval(sync, 30_000).unref();
  }

  return { lookup, scan, searchName, price, artPrinting, refresh, start,
    deckCatalog: () => catalogIndex.index.values(),
    artwork: id => catalogIndex.artwork.get(id),
  };
}
