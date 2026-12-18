import { sets } from './sets.js';
import { RequestError } from './store.js';

const supportedCodes = new Set(sets.map(set => set.code));
const languages = new Set(['EN', 'ES', 'FR', 'ZH', 'KO', 'JA', 'OTRO']);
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
  const printed = required(body.number, 32, 'Ingresá el número de coleccionista.')
    .toUpperCase().replace(/\s+/g, '').split('/')[0];
  const normalized = printed.startsWith(`${setCode}-`) ? printed.slice(setCode.length + 1) : printed;
  if (!/^[A-Z]{0,3}\d{1,5}[A-Z]{0,3}\*?$/.test(normalized) || !/[1-9]/.test(normalized)) {
    throw new RequestError(400, 'Ingresá el número como figura en la carta, por ejemplo 021 o 021A.');
  }
  const number = normalized.replace(/^\d+/, part => String(Number(part)).padStart(3, '0'));
  if (!languages.has(body.language) || !finishes.has(body.finish)) throw new RequestError(400, 'Elegí el idioma y el acabado.');
  return {
    ...detailsInput(body),
    setCode,
    number,
    language: body.language,
    finish: body.finish,
    quantity: quantity(body.quantity),
    operationId: operation(body.operationId),
  };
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
