export const cardLanguages = {
  EN: 'Inglés', FR: 'Francés', ZH: 'Chino', KO: 'Coreano', JA: 'Japonés', ES: 'Español', OTRO: 'Otro',
  ZHS: 'Chino', ZHT: 'Chino',
};
export const isChinese = language => language === 'ZH' || language === 'ZHS' || language === 'ZHT';
export const visibleCardLanguage = language => isChinese(language) ? 'ZH' : language;
export const cardLanguageOptions = Object.entries(cardLanguages).filter(([language]) => visibleCardLanguage(language) === language);

export const collectionOrders = { name: 'Por nombre', set: 'Por set', quantity: 'Más copias', price: 'Mayor precio' };
export const collectionViews = { list: 'Lista', grid: 'Grilla' };
export const defaultPreferences = { cardLanguage: 'EN', collectionOrder: 'name', runesOwned: null, collectionView: 'list', readingLanguage: null };
