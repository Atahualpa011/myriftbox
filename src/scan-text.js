import { collectorNumber } from '../shared/card-code.js';

const printed = '((?:SP|[RST])?[0-9OIL]{1,5}[A-Z]{0,2}[✱★*]?)';
const divisor = '([0-9OIL]{1,3})';
const boundary = '(?=$|[\\s\\p{P}\\p{S}])';
const fraction = String.raw`\s*[/\\]\s*${divisor}`;
const reading = new RegExp(String.raw`(?<![A-Z0-9])(OGN|0GN|OGS|0GS|SFD|UNL|VEN|RAD|OPP|0PP|JDG|RFTB|SGN|KDA|GRFT|PR)[\s\p{P}\p{S}]{0,12}${printed}(?:${fraction})?${boundary}`, 'gu');
const byNumber = new RegExp(String.raw`(?<![A-Z0-9])${printed}${fraction}${boundary}`, 'gu');
const confusedDigits = { O: '0', I: '1', L: '1' };
const digits = text => text.replace(/[OIL]/g, digit => confusedDigits[digit]);

export function scanCodes(text, sets) {
  const content = text.toUpperCase();
  const codes = new Map();
  function add(match, setCode, print, rawTotal, totalMatches) {
    const guess = print.replace(/[✱★]/, '*').replace(/^((?:SP|[RST])?)([0-9OIL]+)/, (_whole, prefix, value) => prefix + digits(value));
    const number = collectorNumber(setCode, guess);
    if (!number) return;
    const suffix = content.slice(match.index + match[0].length);
    const language = suffix.match(/^[\s·•|:.-]*(?:P[\s·•|]+)?(EN|FR|KO|ZH|ES|JA)\b/u)?.[1];
    const promo = /^[\s·•|:.-]*P(?=$|[\s·•|:.-])/u.test(suffix) || ['OPP', 'JDG', 'PR'].includes(setCode);
    const key = `${setCode}-${number}`;
    const previous = codes.get(key);
    codes.set(key, { setCode, number, language: language ?? previous?.language,
      verifiedSet: totalMatches || Boolean(previous?.verifiedSet), total: rawTotal ? Number(digits(rawTotal)) : previous?.total,
      promo: promo || Boolean(previous?.promo) });
  }
  for (const match of content.matchAll(reading)) {
    const [, rawSet, print, total] = match;
    const setCode = rawSet.replace(/^0/, 'O');
    const totalMatches = total && sets.some(set => set.code === setCode && set.total === Number(digits(total)));
    if (sets.some(set => set.code === setCode)) add(match, setCode, print, total, Boolean(totalMatches));
  }
  if (!codes.size) {
    for (const match of content.matchAll(byNumber)) {
      const [, print, total] = match;
      const matchingSets = sets.filter(set => set.total === Number(digits(total)));
      if (matchingSets.length === 1) add(match, matchingSets[0].code, print, total, false);
    }
  }
  return [...codes.values()];
}

export function scanStamp(text) {
  const lines = text.toUpperCase().split(/\r?\n/).map(line => line.replace(/[^A-Z0-9 ]/g, '').trim());
  if (lines.some(line => /^TOP\s*8$/.test(line))) return 'top8';
  if (lines.includes('CHAMPION')) return 'champion';
  if (/\bLAUNCH\s+EXCLUSIVE\b/i.test(text)) return 'launch';
  if (lines.includes('PROMO')) return 'promo';
  return null;
}

export function scanTitle(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim().replace(/^[^\p{L}]+|[^\p{L})!]+$/gu, ''));
  const textLine = line => line.length >= 3 && line.length <= 70 && /^\p{L}[\p{L}\p{M} .,'’()!&-]+$/u.test(line);
  const type = /^(?:(?:chosen|champion|signature|token)\s+)*(unit|gear|spell|rune|legend|battlefield|unité|sort|légende|équipement)(?:\s|$)/i;
  const marker = lines.findIndex(line => type.test(line));
  const candidates = marker >= 0 ? lines.slice(marker + 1) : lines;
  return candidates.find(line => textLine(line) && !type.test(line)) ?? '';
}

export function battlefieldTextMatch(code, match) {
  if (!match) return null;
  const agrees = code && match.codes.find(card => card.setCode === code.setCode && card.number === code.number);
  if (agrees) return { codes: [code], name: agrees.name };

  const title = value => value.replace(/\s+\([^)]*\)$/, '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const name = title(match.name);
  const codes = match.codes.filter(card => title(card.name) === name);
  return codes.length ? { codes, name: codes[0].name } : null;
}
