import { collectorNumber } from '../shared/card-code.js';

const reading = /(?<![A-Z0-9])(OGN|0GN|OGS|0GS|SFD|UNL|VEN|RAD)[ \t\n·:.,|–—-]*((?:SP|[RT])?[0-9OIL]{1,5}[A-Z]{0,2}[✱*]?)(?=\s|$|[/:.·|,])/g;
const confusedDigits = { O: '0', I: '1', L: '1' };

export function scanCodes(text) {
  const codes = new Map();
  for (const match of text.toUpperCase().matchAll(reading)) {
    const setCode = match[1].replace(/^0/, 'O');
    const guess = match[2].replace('✱', '*')
      .replace(/^((?:SP|[RT])?)([0-9OIL]+)/, (_whole, prefix, digits) => prefix + digits.replace(/[OIL]/g, digit => confusedDigits[digit]));
    const number = collectorNumber(setCode, guess);
    if (!number) continue;
    const suffix = text.slice(match.index + match[0].length).toUpperCase();
    const language = suffix.match(/^(?:\s*\/\s*[0-9OIL]{1,3})?[\s·|]*(?:P[\s·|]+)?(EN|FR|KO|ZH|ES|JA)\b/)?.[1];
    const key = `${setCode}-${number}`;
    if (!codes.has(key) || language) codes.set(key, { setCode, number, language });
  }
  return [...codes.values()];
}

export function scanTitle(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim().replace(/^[^\p{L}]+|[^\p{L})!]+$/gu, ''));
  const textLine = line => line.length >= 3 && line.length <= 70 && /^\p{L}[\p{L}\p{M} .,'’()!&-]+$/u.test(line);
  const type = /^(?:(?:chosen|champion|signature|token)\s+)*(unit|gear|spell|rune|legend|battlefield|unité|sort|légende|équipement)(?:\s|$)/i;
  const marker = lines.findIndex(line => type.test(line));
  const candidates = marker >= 0 ? lines.slice(marker + 1) : lines;
  return candidates.find(line => textLine(line) && !type.test(line)) ?? '';
}
