import { collectorNumber } from '../shared/card-code.js';
import { catalogReadingLanguages, scanTitleKey, validScanTitle } from '../shared/scan-languages.js';
import { catalogSets } from './sets.js';

const supported = new Set(catalogSets.map(set => set.code));
const week = 7 * 86_400_000;

function indexNames(rows) {
  const index = new Map();
  for (const [printedName, language, setCode, number, total] of rows) {
    if (!validScanTitle(printedName)) continue;
    const key = scanTitleKey(printedName);
    const matches = index.get(key) ?? [];
    matches.push({ printedName, language, setCode, number, total });
    index.set(key, matches);
  }
  return index;
}

function catalogNames(body) {
  if (!body.printings || typeof body.printings !== 'object') throw new Error('Invalid OpenRift catalog');
  const rows = new Map();
  for (const item of Object.values(body.printings)) {
    const language = catalogReadingLanguages[item.language];
    const [setCode, printed] = item.shortCode?.split('-') ?? [];
    if (!language || !supported.has(setCode) || typeof item.printedName !== 'string') continue;
    const number = collectorNumber(setCode, printed);
    if (!number) continue;
    const total = Number(item.publicCode?.match(/\/(\d{1,3})(?!\d)/)?.[1]) || undefined;
    rows.set(`${language}:${setCode}:${number}:${total}:${item.printedName}`, [item.printedName, language, setCode, number, total]);
  }
  if (!rows.size) throw new Error('No localized titles in OpenRift catalog');
  return [...rows.values()];
}

export function createScanNames({ store, request = fetch, clock = Date.now }) {
  const cached = store.readSnapshot('openrift-names');
  let index = indexNames(cached?.rows ?? []);
  let nextCheck = (cached?.checkedAt ?? -week) + week;

  async function refresh() {
    const now = clock();
    if (now < nextCheck) return;
    nextCheck = now + 3_600_000;
    const response = await request('https://openrift.app/api/v1/catalog', {
      signal: AbortSignal.timeout(20_000), redirect: 'error',
      headers: { 'User-Agent': 'MyRiftBox (https://github.com/Atahualpa011/myriftbox)' },
    });
    if (!response.ok) throw new Error('OpenRift catalog unavailable');
    const rows = catalogNames(await response.json());
    store.writeSnapshot('openrift-names', { checkedAt: now, rows });
    index = indexNames(rows);
    nextCheck = now + week;
  }

  function find(name, language, setCode) {
    const known = index.get(scanTitleKey(name)) ?? [];
    return known.filter(card => (!setCode || card.setCode === setCode)
      && (language === 'ZH' ? ['ZHS', 'ZHT'].includes(card.language) : language === card.language));
  }

  function start() {
    const sync = () => void refresh().catch(() => console.warn('OpenRift sync failed. Kept the available titles.'));
    sync();
    return setInterval(sync, 3_600_000).unref();
  }

  return { find, refresh, start };
}
