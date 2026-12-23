export const cardReadingModels = { EN: 'eng', ZH: 'chi_sim', ZHS: 'chi_sim', ZHT: 'chi_tra', FR: 'fra', KO: 'kor', JA: 'jpn' };

export const catalogReadingLanguages = { SC: 'ZHS', TC: 'ZHT', KR: 'KO', FR: 'FR' };

export function scanTitleKey(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function validScanTitle(value) {
  const key = scanTitleKey(value);
  return key.length >= 3 || (key.length === 2
    && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(key));
}
