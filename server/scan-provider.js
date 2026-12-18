import { collectorNumber } from '../shared/card-code.js';

const base = 'https://api.justtcg.com/v1/';
const languageCodes = {
  english: 'EN', en: 'EN', french: 'FR', fr: 'FR', spanish: 'ES', es: 'ES',
  chinese: 'ZH', 'simplified chinese': 'ZH', 'traditional chinese': 'ZH', zh: 'ZH',
  korean: 'KO', ko: 'KO', japanese: 'JA', ja: 'JA',
};
const finishCodes = { normal: 'normal', foil: 'foil', holofoil: 'foil', 'non-foil': 'normal' };
const lower = value => String(value ?? '').trim().toLowerCase();

function references(variants) {
  const prices = new Map();
  for (const variant of variants ?? []) {
    if (!['near mint', 'nm'].includes(lower(variant.condition))) continue;
    const language = languageCodes[lower(variant.language) || 'english'];
    const finish = finishCodes[lower(variant.printing)];
    const price = variant.price;
    if (!language || !finish || !Number.isFinite(price) || price < 0 || price > 999999.99) continue;
    if (variant.priceStatus && variant.priceStatus !== 'current') continue;
    const key = `${language}:${finish}`;
    const observed = Number(variant.lastUpdated);
    const timestamp = observed > 0 && observed < 1e11 ? observed * 1000 : null;
    const record = { language, finish, cents: Math.round(price * 100), timestamp };
    if (!prices.has(key) || timestamp > (prices.get(key).timestamp ?? 0)) prices.set(key, record);
  }
  return [...prices.values()];
}

export function scanProvider(apiKey, request = fetch) {
  if (!apiKey) return async () => ({ state: 'unconfigured', candidates: [] });
  let setCatalog;
  async function fetchData(path, query = {}) {
    const url = new URL(path, base);
    url.search = new URLSearchParams(query);
    const response = await request(url, { headers: { 'x-api-key': apiKey }, signal: AbortSignal.timeout(3500), redirect: 'error' });
    if (!response.ok) throw new Error('Price provider unavailable');
    const { data } = await response.json();
    if (!Array.isArray(data)) throw new Error('Unexpected price provider data');
    return data;
  }

  async function loadSets() {
    const games = await fetchData('games');
    const game = games.find(candidate => lower(candidate.id).startsWith('riftbound') || lower(candidate.name).startsWith('riftbound'));
    if (typeof game?.id !== 'string') throw new Error('Price provider has no Riftbound game');
    return { game: game.id, sets: await fetchData('sets', { game: game.id }) };
  }

  return async (set, number) => {
    try {
      setCatalog ??= loadSets().catch(error => {
        setCatalog = null;
        throw error;
      });
      const catalog = await setCatalog;
      const names = set.code === 'OGS' ? ['proving grounds', 'origins: proving grounds'] : [lower(set.name)];
      const setId = catalog.sets.find(item => names.includes(lower(item.name)))?.id;
      if (!setId) return { state: 'missing', candidates: [] };
      const rows = await fetchData('cards', { game: catalog.game, set: setId, number, condition: 'NM', limit: '20', include_null_prices: 'true' });
      const candidates = rows
        .filter(card => typeof card.id === 'string' && typeof card.name === 'string' && collectorNumber(set.code, String(card.number)) === number)
        .map(card => ({ id: card.id, name: card.name.trim().slice(0, 120), prices: references(card.variants) }))
        .filter(card => card.name);
      return { state: candidates.length ? 'available' : 'missing', candidates };
    } catch {
      return { state: 'unavailable', candidates: [] };
    }
  };
}
