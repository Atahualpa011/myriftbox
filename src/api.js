export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.', 0);
  }
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    throw new ApiError(result?.error || 'No pudimos cargar los datos. Probá de nuevo.', response.status);
  }
  return result;
}

export const usd = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });
export const number = new Intl.NumberFormat('es-AR');
export const date = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' });

export const finishLabel = { normal: 'Normal', foil: 'Foil', otro: 'Otro' };
export const setColors = { OGN: 'gold', SFD: 'teal', UNL: 'green', VEN: 'red', RAD: 'lavender', OGS: 'olive' };

export function cardArtPath(id, detailed = false) {
  return /^[a-f0-9-]{36}$/.test(id ?? '') ? `/art/${detailed ? 'details' : 'cards'}/${id}.webp` : '';
}

export function parsePrice(value) {
  const entered = value.trim();
  if (!entered) return null;
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(entered)) {
    throw new Error('Ingresá un precio con hasta dos decimales, por ejemplo 4,20.');
  }
  return Math.round(Number(entered.replace(',', '.')) * 100);
}
