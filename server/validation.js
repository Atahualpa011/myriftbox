import { cardLanguages, collectionOrders, collectionViews, visibleCardLanguage } from '../shared/account.js';
import { collectorNumber } from '../shared/card-code.js';
import { cardReadingModels } from '../shared/scan-languages.js';
import { catalogSets } from './sets.js';
import { RequestError } from './store.js';

const supportedCodes = new Set(catalogSets.map(set => set.code));
const languages = new Set(Object.keys(cardLanguages));
const finishes = new Set(['normal', 'foil', 'otro']);
const kinds = new Set(['add', 'remove', 'sale']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function required(value, max, message) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new RequestError(400, message);
  return value.trim();
}

function quantity(value) {
  if (!Number.isInteger(value) || value < 1 || value > 9999) throw new RequestError(400, 'Indicá entre 1 y 9.999 copias.');
  return value;
}

function referencePrice(value) {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 0 || value > 99999999) throw new RequestError(400, 'Revisá el precio de referencia en USD.');
  return value;
}

function operation(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new RequestError(400, 'No se pudo identificar el movimiento.');
  return value;
}

export function cardInput(body = {}) {
  const setCode = body.setCode;
  if (!supportedCodes.has(setCode)) throw new RequestError(400, 'Elegí un set de la lista.');
  const number = collectorNumber(setCode, body.number);
  if (!number) throw new RequestError(400, 'Ingresá el número como figura en la carta, por ejemplo 021 o 021A.');
  if (!languages.has(body.language) || !finishes.has(body.finish)) throw new RequestError(400, 'Elegí el idioma y el acabado.');
  if (body.printingId !== undefined && (typeof body.printingId !== 'string' || !uuid.test(body.printingId))) {
    throw new RequestError(400, 'Elegí una impresión válida.');
  }
  return {
    ...detailsInput(body),
    setCode,
    number,
    printingId: body.printingId,
    language: body.language,
    finish: body.finish,
    quantity: quantity(body.quantity),
    operationId: operation(body.operationId),
  };
}

export function profileInput(body = {}) {
  return required(body.name, 60, 'Ingresá un nombre de hasta 60 caracteres.');
}

export function preferencesInput(body = {}) {
  const { cardLanguage, collectionOrder } = body;
  if (!languages.has(cardLanguage) || typeof collectionOrder !== 'string' || !Object.hasOwn(collectionOrders, collectionOrder)) {
    throw new RequestError(400, 'Elegí un idioma de carta y un orden de colección válidos.');
  }
  return { cardLanguage, collectionOrder };
}

export function runePreferenceInput(body) {
  if (typeof body?.runesOwned !== 'boolean' || (Object.hasOwn(body, 'initialize') && typeof body.initialize !== 'boolean')) {
    throw new RequestError(400, 'Elegí si querés contar las runas como obtenidas.');
  }
  return { runesOwned: body.runesOwned, initialize: body.initialize ?? false };
}

export function collectionViewInput(body) {
  const view = body?.collectionView;
  if (typeof view !== 'string' || !Object.hasOwn(collectionViews, view)) {
    throw new RequestError(400, 'Elegí la vista de lista o grilla.');
  }
  return view;
}

export function readingLanguageInput(body) {
  const language = body?.readingLanguage;
  if (typeof language !== 'string' || !Object.hasOwn(cardReadingModels, language)) {
    throw new RequestError(400, 'Elegí un idioma de lectura disponible en el escáner.');
  }
  return visibleCardLanguage(language);
}

export function detailsInput(body = {}) {
  return {
    name: required(body.name, 120, 'Ingresá un nombre de hasta 120 caracteres.'),
    referenceCents: referencePrice(body.referenceCents),
  };
}

export function moveInput(body = {}) {
  if (!kinds.has(body.kind)) throw new RequestError(400, 'Elegí un movimiento válido.');
  return { kind: body.kind, quantity: quantity(body.quantity), operationId: operation(body.operationId) };
}
