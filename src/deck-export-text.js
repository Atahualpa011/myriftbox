const headings = {
  legend: 'Legend', champion: 'Champion', main: 'MainDeck', runes: 'Runes',
  battlefields: 'Battlefields', sideboard: 'Sideboard', tokens: 'Tokens',
};

export function exportDeckList(deck) {
  const blocks = Object.entries(headings).flatMap(([section, title]) => {
    const rows = deck.rows.filter(row => row.section === section);
    if (!rows.length) return [];
    const lines = rows.map(row => {
      if (row.quantity == null) return row.input;
      const name = row.name.replace(/\s+/g, ' ').trim();
      const reference = row.code && name !== row.code ? `${name} (${row.code})` : name;
      return `${row.quantity} ${reference}`;
    });
    return [`${title}:\n${lines.join('\n')}`];
  });
  const list = blocks.join('\n\n');
  // Keep long, already accepted lists importable when adding names would exceed the input limits.
  if (deck.format === 'list' && (deck.rows.length + blocks.length > 250 || new TextEncoder().encode(list).length > 10000
    || deck.rows.some(row => row.quantity > 9999))) return deck.source;
  return list;
}

function formatCardCode(code, sets) {
  const match = /^([A-Z]{2,4})-(R|SP)?(\d{1,5})([ABCS*])?$/i.exec(code ?? '');
  if (!match || !Object.hasOwn(sets, match[1].toUpperCase()) || Number(match[3]) === 0) return null;
  const [, set, prefix = '', digits, suffix = ''] = match;
  const width = prefix.toUpperCase() === 'SP' ? 1 : prefix ? 2 : 3;
  const variant = suffix.toLowerCase() === 's' ? '*' : suffix.toLowerCase();
  return `${set.toUpperCase()}-${prefix.toUpperCase()}${String(Number(digits)).padStart(width, '0')}${variant}`;
}

export async function exportDeckCode(deck) {
  if (deck.format === 'code') return deck.source.replace(/^c[oó]digo\s*:\s*/i, '').replace(/=+$/, '').toUpperCase();

  const { getCodeFromDeck, SET_MAP } = await import('@piltoverarchive/riftbound-deck-codes');
  const main = new Map();
  const side = new Map();
  const legends = [];
  let champion;
  for (const row of deck.rows) {
    if (!row.code || row.quantity == null || row.issue === 'ambiguous') {
      throw new Error('Revisá las cartas sin resolver antes de exportar el código. Podés exportar la lista igualmente.');
    }
    const cardCode = formatCardCode(row.code, SET_MAP);
    if (!cardCode || row.section === 'tokens') {
      throw new Error(`El formato de código no admite ${row.code}. Podés exportar la lista igualmente.`);
    }
    if (row.section === 'champion') {
      if (champion || row.quantity !== 1) throw new Error('Dejá una sola copia en la sección Campeón elegido para generar el código.');
      champion = cardCode;
    }
    if (row.section === 'legend') {
      if (row.quantity !== 1) throw new Error('Dejá una sola copia por carta en Leyendas para generar el código.');
      legends.push(cardCode);
      if (legends.length > 1) continue;
    }
    const section = row.section === 'sideboard' ? side : main;
    section.set(cardCode, (section.get(cardCode) ?? 0) + row.quantity);
  }
  const toCards = section => Array.from(section, ([cardCode, count]) => ({ cardCode, count }));
  const cards = toCards(main);
  const sideboard = toCards(side);
  if ([...cards, ...sideboard].some(({ count }) => count > 9999)) {
    throw new Error('Hay más de 9.999 copias de una carta en una sección. Podés exportar la lista.');
  }
  return getCodeFromDeck(cards, sideboard, champion, legends.slice(1));
}
