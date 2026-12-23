import { getDeckFromCode } from '@piltoverarchive/riftbound-deck-codes';
import { collectorNumber } from '../shared/card-code.js';
import { RequestError } from './store.js';
import { piltoverDeck } from './piltover-decks.js';

const sectionNames = {
  legend: 'legend', legends: 'legend', leyenda: 'legend', leyendas: 'legend',
  champion: 'champion', chosenchampion: 'champion', campeon: 'champion', campeonelegido: 'champion',
  main: 'main', maindeck: 'main', mazoprincipal: 'main',
  runes: 'runes', runedeck: 'runes', runas: 'runes', mazoderunas: 'runes',
  battlefield: 'battlefields', battlefields: 'battlefields', campodebatalla: 'battlefields', camposdebatalla: 'battlefields',
  sideboard: 'sideboard', side: 'sideboard', banquillo: 'sideboard',
  tokens: 'tokens', fichas: 'tokens',
};
const typeSections = { Legend: 'legend', Rune: 'runes', Battlefield: 'battlefields', Token: 'tokens' };
const codePattern = /(?:^|[\s[(])([A-Z]{2,4})[ -]+([A-Z]{0,2}\d{1,5}[A-Z]{0,3}\*?)(?:\/\d{1,5})?[)\]]?$/i;
const identifier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const rowLimit = 250;
const runeAliases = new Map();
for (const [domain, labels] of Object.entries({
  fury: ['furia', 'red', 'roja', 'rojas'],
  calm: ['calma', 'green', 'verde', 'verdes'],
  mind: ['mente', 'blue', 'azul', 'azules'],
  body: ['cuerpo', 'orange', 'naranja', 'naranjas'],
  chaos: ['caos', 'purple', 'violeta', 'violetas', 'morada', 'moradas'],
  order: ['orden', 'yellow', 'amarilla', 'amarillas'],
})) {
  for (const label of [domain, ...labels]) runeAliases.set(label, domain);
}

function key(value) {
  return value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function runeDomain(value, allowShort = false) {
  const name = key(value.replace(/\s+\([^)]*\)$/, ''));
  const label = name.replace(/^runas?(?:dela|del|de)?/, '').replace(/runes?$/, '');
  return allowShort || label !== name ? runeAliases.get(label) : undefined;
}

function codeIn(text) {
  const match = codePattern.exec(text);
  if (!match) return null;
  const set = match[1].toUpperCase();
  const number = collectorNumber(set, match[2]);
  if (!number) return null;
  return { code: `${set}-${number}`, name: text.slice(0, match.index).replace(/[\s([\-]+$/, '') };
}

function cardLine(input, quantity, section) {
  const reference = codeIn(input);
  return { input, quantity, section, code: reference?.code, name: reference?.name || (reference ? '' : input) };
}

function decode(source) {
  try {
    const parsed = getDeckFromCode(source.toUpperCase().replace(/=+$/, ''), { signedSuffix: '*' });
    const main = parsed.mainDeck.map(card => cardLine(card.cardCode, card.count));
    if (parsed.chosenChampion) {
      const champion = main.find(row => row.code === codeIn(parsed.chosenChampion)?.code);
      // Deck codes store the champion as metadata as well as a copy in the main deck.
      if (champion) {
        champion.quantity--;
        main.unshift(cardLine(parsed.chosenChampion, 1, 'champion'));
      }
    }
    const rows = [
      ...main.filter(row => row.quantity > 0),
      ...(parsed.additionalLegends ?? []).map(code => cardLine(code, 1, 'legend')),
      ...parsed.sideboard.map(card => cardLine(card.cardCode, card.count, 'sideboard')),
    ];
    if (!rows.length || rows.length > rowLimit || rows.some(row => !row.code || !Number.isSafeInteger(row.quantity) || row.quantity > 9999 || row.quantity < 1)) {
      throw new Error('Invalid deck rows');
    }
    return rows;
  } catch {
    throw new RequestError(400, 'El código de mazo está incompleto o usa un formato que todavía no reconocemos.');
  }
}

function readList(source) {
  const lines = source.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > rowLimit) throw new RequestError(400, `Pegá una lista de hasta ${rowLimit} renglones.`);
  let section;
  const rows = [];
  for (const input of lines) {
    const heading = key(input.normalize('NFKC').replace(/[[(]\s*\d+(?:\s*[/⁄]\s*\d+)?\s*[)\]]/g, ''))
      .replace(/^\d+|\d+$/g, '');
    if (Object.hasOwn(sectionNames, heading)) {
      section = sectionNames[heading];
      continue;
    }
    if (/^(?:#|\/\/)/.test(input)) continue;
    const content = input.replace(/^[-•]\s+/, '');
    const count = /^(\d+)\s*[x×]\s*(?=\S)|^(\d+)\s+(?=\S)/i.exec(content);
    const quantity = count ? Number(count[1] ?? count[2]) : 1;
    if (quantity > 0 && quantity <= 9999 && (count || codeIn(content) || ['legend', 'champion', 'battlefields'].includes(section)
      || runeDomain(content, section === 'runes'))) {
      rows.push(cardLine(content.slice(count?.[0].length ?? 0), quantity, section));
    } else {
      rows.push({ input, section, quantity: null, issue: 'invalid' });
    }
  }
  if (!rows.some(row => !row.issue)) throw new RequestError(400, 'Agregá al menos una carta. Por ejemplo, 2 OGN-001 o 2 Blazing Scorcher.');
  return rows;
}

export function deckSource(value) {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > 10000) {
    throw new RequestError(400, 'Pegá un código o una lista de hasta 10 KB.');
  }
  return value.trim();
}

function deckName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) {
    throw new RequestError(400, 'Elegí un nombre de hasta 80 caracteres.');
  }
  return value.trim();
}

const printingRune = card => card.type === 'Rune' ? runeDomain(card.cleanName || card.name) : undefined;
const identity = card => {
  const rune = printingRune(card);
  return rune ? `rune:${rune}` : card.oracleId || key(card.cleanName || card.name);
};

function append(index, value, card) {
  if (!index.has(value)) index.set(value, []);
  index.get(value).push(card);
}

function choose(candidates, name) {
  if (!candidates?.length) return null;
  const named = name && candidates.filter(card => key(card.name) === key(name));
  const choices = named?.length ? named : candidates;
  if (choices.some(card => identity(card) !== identity(choices[0]))) return false;
  return choices.find(card => card.edition === 'base') ?? choices[0];
}

function comparator(riftHunt, ownedCards) {
  const byName = new Map();
  const byCode = new Map();
  const byPrinting = new Map();
  const byRune = new Map();
  const available = new Map();
  for (const group of riftHunt?.deckCatalog?.() ?? []) {
    for (const card of group) {
      const code = `${card.setCode}-${card.number}`;
      append(byCode, code, card);
      for (const name of new Set([card.name, card.cleanName].filter(Boolean).map(key))) append(byName, name, card);
      byPrinting.set(card.id, card);
      const rune = printingRune(card);
      if (rune) append(byRune, rune, card);
    }
  }
  for (const card of ownedCards) {
    const code = `${card.setCode}-${card.number}`;
    const match = (card.printingId && byPrinting.get(card.printingId)) || choose(byCode.get(code), card.name);
    const manualRune = !match && runeDomain(card.name);
    const inventoryKey = match ? identity(match) : manualRune ? `rune:${manualRune}` : code;
    available.set(inventoryKey, (available.get(inventoryKey) ?? 0) + card.quantity);
  }

  return function compare(source, format) {
    const input = source.replace(/^c[oó]digo\s*:\s*/i, '');
    const looksLikeCode = /^[a-z2-7]{8,2048}={0,6}$/i.test(input) && /[A-Z2-7]/.test(input);
    const isCode = format === 'code' || (format === undefined && looksLikeCode);
    if (isCode && !looksLikeCode) throw new RequestError(400, 'Pegá un código de mazo de Riftbound válido.');
    const requested = isCode ? decode(input) : readList(source);
    const rows = [];
    const combined = new Map();
    for (const row of requested) {
      const requestedRune = !row.issue && runeDomain(row.name, row.section === 'runes');
      const matches = row.issue ? null : row.code ? byCode.get(row.code) : byName.get(key(row.name));
      const card = choose(matches ?? byRune.get(requestedRune), row.name);
      const rune = card ? printingRune(card) : requestedRune;
      const section = rune || card?.type === 'Rune' ? 'runes' : row.section || typeSections[card?.type] || 'main';
      const inventoryKey = card ? identity(card) : rune ? `rune:${rune}` : row.code;
      const issue = row.issue || (card === false ? 'ambiguous' : !card && !rune && !available.has(inventoryKey) ? 'unknown' : undefined);
      const resolved = { ...row, section, issue, name: card?.name || row.name || row.input,
        code: row.code || (card ? `${card.setCode}-${card.number}` : undefined), imageId: card?.id,
      };
      if (issue) {
        rows.push(resolved);
        continue;
      }
      const rowKey = `${section}:${resolved.code}:${inventoryKey}`;
      const previous = combined.get(rowKey);
      if (previous) previous.quantity += row.quantity;
      else {
        const item = { ...resolved, inventoryKey };
        combined.set(rowKey, item);
        rows.push(item);
      }
    }
    const totals = { required: 0, owned: 0, missing: 0, pending: 0 };
    const remaining = new Map(available);
    // Allocate the main list before the sideboard, even if the source lists the sideboard first.
    rows.sort((first, second) => Number(first.section === 'sideboard') - Number(second.section === 'sideboard'));
    return { format: isCode ? 'code' : 'list', totals, rows: rows.map(({ inventoryKey, ...row }) => {
      totals.required += row.quantity ?? 0;
      if (row.issue) {
        totals.pending++;
        return row;
      }
      const availableCopies = remaining.get(inventoryKey) ?? 0;
      const owned = Math.min(row.quantity, availableCopies);
      remaining.set(inventoryKey, availableCopies - owned);
      const missing = row.quantity - owned;
      totals.owned += owned;
      totals.missing += missing;
      return { ...row, owned, missing };
    }) };
  };
}

export function installDecks(app, requireUser, store, riftHunt, requestPiltover) {
  const compare = req => comparator(riftHunt, store.list(req.user.id));
  app.get('/api/decks', requireUser, (req, res) => {
    const summarize = compare(req);
    res.json({ decks: store.listDecks(req.user.id).map(deck => ({ ...deck, ...summarize(deck.source) })) });
  });
  app.post('/api/decks/preview', requireUser, async (req, res) => {
    const { format } = req.body ?? {};
    const source = deckSource(req.body?.source);
    if (format === 'link') {
      const imported = await piltoverDeck(source, requestPiltover);
      return res.json({ ...compare(req)(deckSource(imported.source), 'list'), ...imported });
    }
    if (format !== undefined && format !== 'list' && format !== 'code') throw new RequestError(400, 'Elegí Lista, Código o Enlace.');
    res.json(compare(req)(source, format));
  });
  app.post('/api/decks', requireUser, (req, res) => {
    const { id, name, source } = req.body ?? {};
    if (typeof id !== 'string' || !identifier.test(id)) throw new RequestError(400, 'No se pudo identificar el mazo.');
    const input = { id, name: deckName(name), source: deckSource(source) };
    const deckSummary = compare(req)(input.source);
    const deck = store.saveDeck(req.user.id, input);
    res.status(201).json({ deck: { ...deck, ...deckSummary } });
  });
  app.patch('/api/decks/:id', requireUser, (req, res) => {
    const { name, source } = req.body ?? {};
    const nextSource = source === undefined ? undefined : deckSource(source);
    const summarize = compare(req);
    if (nextSource !== undefined) summarize(nextSource);
    const deck = store.updateDeck(req.user.id, req.params.id, deckName(name), nextSource);
    res.json({ deck: { ...deck, ...summarize(deck.source) } });
  });
  app.delete('/api/decks/:id', requireUser, (req, res) => {
    store.deleteDeck(req.user.id, req.params.id);
    res.sendStatus(204);
  });
}
