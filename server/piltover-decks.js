import { RequestError } from './store.js';

const origin = 'https://piltoverarchive.com';
const deckPath = /^\/decks\/(?:view\/)?([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i;
const printingCode = /^[A-Z]{2,4}-[A-Z]{0,2}\d{1,5}[A-Z]{0,3}\*?(?:\/\d{1,5})?$/i;
const unavailable = 'Piltover Archive no respondió con el mazo. Probá de nuevo o pegá su código o lista.';
const sections = [
  ['champions', 'Champion'], ['runes', 'Runes'], ['battlefields', 'Battlefields'],
  ['maindeck', 'MainDeck'], ['sideboard', 'Sideboard'],
];

function linkId(source) {
  const input = /^(?:www\.)?piltoverarchive\.com\//i.test(source) ? `https://${source}` : source;
  const url = URL.parse(input);
  const id = deckPath.exec(url?.pathname ?? '')?.[1];
  if (!id || url.protocol !== 'https:' || !['piltoverarchive.com', 'www.piltoverarchive.com'].includes(url.host)
    || url.username || url.password) {
    throw new RequestError(400, 'Pegá el enlace para compartir de un mazo de Piltover Archive.');
  }
  return id.toLowerCase();
}

async function readDeck(id, request) {
  let response;
  try {
    response = await request(`${origin}/api/external/v1/decks/${id}?expand=cards`, {
      headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new RequestError(502, unavailable);
  }
  if ([401, 403, 404].includes(response.status)) {
    throw new RequestError(404, 'Ese mazo no está disponible. Revisá el enlace o compartilo como público u oculto con enlace.');
  }
  if (!response.ok) throw new RequestError(502, unavailable);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 1024 * 1024) throw new Error('Deck response too large');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } catch {
    throw new RequestError(502, unavailable);
  }
}

function cardLine(row, quantity = row?.quantity ?? 1) {
  const code = typeof row?.variantNumber === 'string' && printingCode.test(row.variantNumber)
    ? row.variantNumber.replace(/(\d)s(?=\/|$)/i, '$1*') : '';
  const title = row?.card?.name ?? row?.name;
  const name = typeof title === 'string' && title.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999 || (!code && !name)) {
    throw new RequestError(502, unavailable);
  }
  return `${quantity} ${[name, code].filter(Boolean).join(' ')}`;
}

export async function piltoverDeck(source, request = fetch) {
  const deck = await readDeck(linkId(source), request);
  if (deck?.status === 'private') {
    throw new RequestError(404, 'Ese mazo es privado en Piltover Archive. Compartilo como público u oculto con enlace.');
  }
  if (typeof deck?.name !== 'string' || !deck.expandedCards) throw new RequestError(502, unavailable);

  const extraLegends = deck.expandedCards.additionalLegends ?? deck.additionalLegends ?? [];
  if (!Array.isArray(extraLegends)) throw new RequestError(502, unavailable);
  const legends = [deck.legend, ...extraLegends].filter(Boolean);
  const lines = legends.length ? ['Legend:', ...legends.map(row => cardLine(row, 1))] : [];
  for (const [field, title] of sections) {
    const raw = deck[field] ?? [];
    const expanded = deck.expandedCards[field] ?? [];
    if (!Array.isArray(raw) || !Array.isArray(expanded) || raw.length !== expanded.length) throw new RequestError(502, unavailable);
    if (expanded.length) lines.push(`${title}:`, ...expanded.map(row => cardLine(row)));
  }

  return { source: lines.join('\n'), suggestedName: deck.name.trim().slice(0, 80) };
}
