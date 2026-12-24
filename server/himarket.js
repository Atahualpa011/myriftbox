import { priceSlot } from './rifthunt.js';

const base = 'https://www.himarket.hk/api/public/v1/';
const day = 86_400_000;
const languages = { zhs: 'ZHS', zht: 'ZHT', ko: 'KO', fr: 'FR', ja: 'JA', es: 'ES' };
const finishes = { nonfoil: 'normal', foil: 'foil' };
const printingPattern = /^rb-[a-z0-9]{2,5}-[a-z0-9]+(?:\*)?$/;
const titleKey = name => name.normalize('NFKC').trim().toLowerCase();
const toCents = value => Number.isFinite(value) && value > 0 && value <= 999999.99 ? Math.round(value * 100) : null;

function cardLink(value, id) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return url.origin === 'https://www.himarket.hk' && url.pathname.startsWith('/riftbound/cards/')
    && url.pathname.endsWith('/' + id.slice(3)) ? url.href : null;
}

function marketRows(body) {
  if (!Array.isArray(body.rows) || !Array.isArray(body.marketPrices?.rows)) throw new Error('Invalid HiMarket snapshot');
  const prices = {};
  const links = {};
  function update(row, values) {
    const { printingId, cardName, language, finish } = row;
    if (!printingPattern.test(printingId) || typeof cardName !== 'string') return;
    const url = cardLink(row.url, printingId);
    if (!url) return;
    links[printingId] = url;
    if (!Object.hasOwn(languages, language) || !Object.hasOwn(finishes, finish)
        || !Object.values(values).some(value => value != null)) return;
    const key = [printingId, languages[language], finishes[finish]].join(':');
    prices[key] = { ...prices[key], name: cardName, language: languages[language], finish: finishes[finish], url, ...values };
  }
  for (const row of body.rows) {
    update(row, row.condition === 'NM' && !row.preorder
      ? { ask: toCents(row.lowestAskHkd), bid: toCents(row.highestBidHkd) } : {});
  }
  for (const row of body.marketPrices.rows) {
    update(row, { avg1: toCents(row.avg1Hkd), avg7: toCents(row.avg7Hkd), avg30: toCents(row.avg30Hkd),
      lastSaleDate: row.lastSaleDate, sales30: Number.isSafeInteger(row.sales30) ? row.sales30 : null });
  }
  return { prices, links };
}

function historyRows(body, url, now) {
  if (!Array.isArray(body.finishes) || body.basis !== 'nmEquivalent' || typeof body.cardName !== 'string') {
    throw new Error('Invalid HiMarket history');
  }
  const quotes = {};
  const oldest = new Date(now - 365 * day).toISOString().slice(0, 10);
  for (const result of body.finishes) {
    const finish = Object.hasOwn(finishes, result.finish) ? finishes[result.finish] : null;
    if (!finish || !Array.isArray(result.trades)) continue;
    for (const trade of result.trades) {
      const language = Object.hasOwn(languages, trade.language) ? languages[trade.language] : null;
      const cents = toCents(trade.nmEquivalentHkd);
      if (!language || !cents || !/^\d{4}-\d{2}-\d{2}$/.test(trade.date) || trade.date < oldest || trade.finish !== result.finish) continue;
      const key = `${body.printingId}:${language}:${finish}`;
      const prior = quotes[key];
      if (!prior || trade.date > prior.historicalDate) {
        quotes[key] = { name: body.cardName, language, finish, url, historicalDate: trade.date, historical: cents, count: 1 };
      } else if (trade.date === prior.historicalDate) {
        prior.historical += cents;
        prior.count += 1;
      }
    }
  }
  return Object.fromEntries(Object.entries(quotes).map(([key, { count, ...quote }]) => [key, {
    ...quote, historical: Math.round(quote.historical / count),
  }]));
}

export function createHiMarket({ store, request = fetch, clock = Date.now }) {
  let snapshot = store.readSnapshot('himarket') ?? { market: {}, links: {}, history: {} };
  let lastSlot = snapshot.slot;

  function save(next) {
    store.writeSnapshot('himarket', next);
    snapshot = next;
  }

  async function download(path) {
    const response = await request(base + path, {
      signal: AbortSignal.timeout(12_000), redirect: 'error',
      headers: { 'User-Agent': 'MyRiftBox (https://github.com/Atahualpa011/myriftbox)' },
    });
    if (!response.ok) throw new Error('HiMarket unavailable');
    const body = await response.json();
    if (body.version !== 1 || body.game !== 'riftbound' || body.currency !== 'HKD') throw new Error('Unexpected HiMarket response');
    return body;
  }

  async function refresh() {
    const now = clock();
    const slot = priceSlot(now);
    if (slot === lastSlot) return;
    lastSlot = slot;
    const body = await download('market?game=riftbound');
    const { prices, links } = marketRows(body);
    save({ ...snapshot, slot, market: prices, links });

    const ids = store.nonEnglishCardCodes().map(card => `rb-${card.setCode}-${card.number}`.toLowerCase());
    const due = ids.filter(id => printingPattern.test(id) && links[id] && now - (snapshot.history[id]?.checkedAt ?? -day) >= day);
    for (let offset = 0; offset < due.length; offset += 4) {
      const batch = await Promise.all(due.slice(offset, offset + 4).map(async id => {
        try {
          const body = await download('history?days=365&printingId=' + encodeURIComponent(id));
          if (body.printingId !== id) throw new Error('Unexpected HiMarket printing');
          return [id, { checkedAt: now, prices: historyRows(body, links[id], now) }];
        } catch {
          return [id, { ...snapshot.history[id], checkedAt: now }];
        }
      }));
      save({ ...snapshot, history: { ...snapshot.history, ...Object.fromEntries(batch) } });
    }
  }

  function quotes(card) {
    const id = `rb-${card.setCode}-${card.number}`.toLowerCase();
    const historic = snapshot.history[id]?.prices;
    const oldest = new Date(clock() - 365 * day).toISOString().slice(0, 10);
    return Object.values(languages).flatMap(language => Object.values(finishes).flatMap(finish => {
      const key = [id, language, finish].join(':');
      const live = snapshot.market[key];
      const previous = historic?.[key];
      const quote = { ...(previous?.historicalDate >= oldest ? previous : null), ...live };
      return quote.name && titleKey(quote.name) === titleKey(card.name) ? [quote] : [];
    }));
  }

  function start() {
    const sync = () => void refresh().catch(() => console.warn('HiMarket sync failed. Kept the available prices.'));
    sync();
    return setInterval(sync, 30_000).unref();
  }

  return { quotes, refresh, start };
}
