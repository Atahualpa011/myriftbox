import { collectorNumber } from '../shared/card-code.js';
import { catalogReadingLanguages, scanTitleKey, validScanTitle } from '../shared/scan-languages.js';

const printed = '((?:SP|[RST])?[0-9OIL]{1,5}[A-Z]{0,2}[✱★*]?)';
const divisor = '([0-9OIL]{1,3})';
const boundary = '(?=$|[\\s\\p{P}\\p{S}])';
const fraction = String.raw`\s*[/\\]\s*${divisor}`;
const reading = new RegExp(String.raw`(?<![A-Z0-9])(OGN|0GN|OGS|0GS|SFD|UNL|VEN|RAD|OPP|0PP|JDG|RFTB|SGN|KDA|GRFT|PR)[\s\p{P}\p{S}]{0,12}${printed}(?:${fraction})?${boundary}`, 'gu');
const byNumber = new RegExp(String.raw`(?<![A-Z0-9])${printed}${fraction}${boundary}`, 'gu');
const confusedDigits = { O: '0', I: '1', L: '1' };
const digits = text => text.replace(/[OIL]/g, digit => confusedDigits[digit]);

export function scanCodes(text, sets) {
  const content = text.normalize('NFKC').toUpperCase();
  const codes = new Map();
  function add(match, setCode, print, rawTotal, totalMatches, inferredSet = false) {
    const guess = print.replace(/[✱★]/, '*').replace(/^((?:SP|[RST])?)([0-9OIL]+)/, (_whole, prefix, value) => prefix + digits(value));
    const number = collectorNumber(setCode, guess);
    if (!number) return;
    const suffix = content.slice(match.index + match[0].length);
    const printedLanguage = suffix.match(/^[\s·•|:.-]*(?:P[\s·•|]+)?(EN|FR|KO|KR|ZH|SC|TC|ES|JA|JP)\b/u)?.[1];
    const language = printedLanguage === 'JP' ? 'JA' : catalogReadingLanguages[printedLanguage] ?? printedLanguage;
    const promo = /^[\s·•|:.-]*P(?=$|[\s·•|:.-])/u.test(suffix) || ['OPP', 'JDG', 'PR'].includes(setCode);
    const key = `${setCode}-${number}`;
    const previous = codes.get(key);
    codes.set(key, { setCode, number, observedNumber: guess, language: language ?? previous?.language,
      verifiedSet: totalMatches || Boolean(previous?.verifiedSet), total: rawTotal ? Number(digits(rawTotal)) : previous?.total,
      promo: promo || Boolean(previous?.promo), ...(inferredSet && !previous?.verifiedSet ? { inferredSet } : {}) });
  }
  for (const match of content.matchAll(reading)) {
    const [, rawSet, print, total] = match;
    const setCode = rawSet.replace(/^0/, 'O');
    const totalMatches = total && sets.some(set => set.code === setCode && set.total === Number(digits(total)));
    const possibleSets = total && !totalMatches ? sets.filter(set => set.total === Number(digits(total))) : [];
    const nearSet = possibleSets.length === 1 && possibleSets[0].code.length === setCode.length
      && Array.from(setCode).filter((letter, i) => letter !== possibleSets[0].code[i]).length === 1 ? possibleSets[0] : null;
    if (nearSet) add(match, nearSet.code, print, total, false, true);
    else if (sets.some(set => set.code === setCode)) add(match, setCode, print, total, Boolean(totalMatches));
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
  const textLine = line => line.length <= 70 && /^[\p{L}][\p{L}\p{M}\p{N} .,'’()!?&|:・：「」【】-]+$/u.test(line)
    && validScanTitle(line);
  const type = /^(?:(?:chosen|champion|signature|token)\s+)*(unit|gear|spell|rune|legend|battlefield|unité|sort|légende|équipement)(?:\s|$)/i;
  const marker = lines.findIndex(line => type.test(line));
  const candidates = marker >= 0 ? lines.slice(marker + 1) : lines;
  return candidates.find(line => textLine(line) && !type.test(line)) ?? '';
}

export function exactScanTitle(card, name) {
  if (card.printedName) return scanTitleKey(card.printedName) === scanTitleKey(name);
  const title = value => value.replace(/\s+\([^)]*\)$/, '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return title(card.name) === title(name);
}

function oneDigitOff(observed, expected) {
  const parts = value => /^(\D*?)(\d+)([A-Z]*\*?)$/.exec(value);
  const actual = parts(observed);
  const reference = parts(expected);
  if (!actual || !reference || actual[1] !== reference[1] || (actual[3] && actual[3] !== reference[3])) return false;
  const seen = actual[2];
  const digits = reference[2];
  if (seen.length < 2 || digits.length < 3) return false;
  if (seen.length === digits.length) return Array.from(seen).filter((digit, i) => digit !== digits[i]).length <= 1;
  return digits.length === seen.length + 1 && Array.from(digits).some((_, i) => digits.slice(0, i) + digits.slice(i + 1) === seen);
}

export function reconcileScan(code, match) {
  if (!match) return null;
  if (!code) {
    const codes = match.codes.filter(card => exactScanTitle(card, match.name));
    return codes.length ? { codes, name: codes[0].name } : null;
  }
  const compatible = match.codes.filter(card => card.setCode === code.setCode && (!code.total || !card.total || card.total === code.total));
  const exactName = compatible.filter(card => exactScanTitle(card, match.name));
  const candidates = exactName.length ? exactName : compatible;
  const observed = code.observedNumber ?? code.number;
  const exact = candidates.find(card => card.number === code.number && observed === code.number);
  if (exact) return { codes: [code], name: exact.name };
  const possible = candidates.filter(card => card.number === code.number || oneDigitOff(observed, card.number));
  if (possible.length !== 1) return null;
  const choice = possible[0];
  return { codes: [{ ...code, number: choice.number }], name: choice.name };
}
