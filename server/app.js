import express from 'express';
import { gzipSync } from 'node:zlib';
import { installAuth } from './auth.js';
import { installAdmin } from './admin.js';
import { installDecks } from './decks.js';
import { collectionCatalog, sortCatalog } from './collection-catalog.js';
import { catalogSets, sets, summarize } from './sets.js';
import { scanProvider } from './scan-provider.js';
import { cardArtLoader } from './card-art.js';
import { collectorNumber } from '../shared/card-code.js';
import { isChinese } from '../shared/account.js';
import { cardReadingModels, scanTitleKey, validScanTitle } from '../shared/scan-languages.js';
import { RequestError } from './store.js';
import { cardInput, collectionViewInput, moveInput, preferencesInput, profileInput, readingLanguageInput, runePreferenceInput } from './validation.js';

export function createApp({ config, store, riftHunt, scanNames, hiMarket, visualIndex, artPath, exchangeForTest, requestPiltover }) {
  const app = express();
  const compressedIndex = visualIndex && gzipSync(visualIndex);
  const findCatalogCard = scanProvider(config.justTcgKey);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(self)',
    });
    if (!config.dev) {
      res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    }
    next();
  });

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('Origin') !== config.origin) {
      return res.status(403).json({ error: 'La solicitud no corresponde a esta aplicación.' });
    }
    next();
  }, express.json({ limit: '12kb' }));

  const { requireUser, adminGate } = installAuth(app, store, config, exchangeForTest);
  installAdmin(app, adminGate, store, config);
  installDecks(app, requireUser, store, riftHunt, requestPiltover);

  if (artPath) {
    const fullArt = cardArtLoader(id => riftHunt?.artwork?.(id));
    app.get(/^\/art\/full\/([a-f0-9-]{36})\.webp$/, (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    }, requireUser, async (req, res) => {
      const image = await fullArt(req.params[0]);
      if (!image) return res.status(404).end();
      res.set('Cache-Control', 'private, max-age=86400').type('image/webp').send(image);
    });
    app.get(/^\/art\/(?:(?:cards|details)\/[a-f0-9-]{36}|sets\/[A-Z]{3})\.webp$/, requireUser, (req, res, next) => {
      res.sendFile(req.path.slice('/art/'.length), { root: artPath, cacheControl: false,
        headers: { 'Cache-Control': 'private, max-age=604800' },
      }, error => {
        if (!error) return;
        if (res.headersSent) return next(error);
        res.set('Cache-Control', 'no-store').status(error.status ?? 500).end();
      });
    });
  }

  function findPrinting(card, candidates = riftHunt?.lookup(card.setCode, card.number).candidates ?? []) {
    if (card.printingId) return candidates.find(candidate => candidate.id === card.printingId);
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  function validateFinish(card, printing = findPrinting(card)) {
    const available = printing?.finishes ?? [];
    if (available.length && !available.includes(card.finish)) {
      throw new RequestError(400, 'Ese acabado no existe para esta impresión. Revisá las opciones del catálogo.');
    }
  }

  function withCatalog(card) {
    const riftHuntPrice = riftHunt?.price(card);
    const imageId = card.printingId || riftHunt?.artPrinting?.(card);
    const printing = findPrinting(card);
    const availableFinishes = printing?.finishes ?? [];
    const hiMarketPrices = card.language !== 'EN' && printing && uniquePrinting(printing)
      ? hiMarket?.quotes(printing).filter(price => price.finish === card.finish
        && (card.language === 'ZH' ? isChinese(price.language) : price.language === card.language)) : null;
    const englishPrice = card.language === 'EN' ? null : riftHunt?.price({ ...card, language: 'EN' });
    const landscape = printing?.type === 'Battlefield' || Boolean(imageId && riftHunt?.artwork?.(imageId)?.landscape);
    return { ...card, landscape, rarity: printing?.rarity, ...(riftHuntPrice ? { riftHuntPrice } : {}), ...(imageId ? { imageId } : {}),
      ...(hiMarketPrices?.length ? { hiMarketPrices } : {}), ...(englishPrice ? { englishPrice } : {}), availableFinishes };
  }

  function uniquePrinting(card) {
    return riftHunt?.lookup(card.setCode, card.number).candidates.length === 1;
  }

  function sendInventory(res, owner, card) {
    const cards = store.list(owner).map(withCatalog);
    const { owned, total } = collectionCatalog(riftHunt, cards);
    res.json({ cards, sets: catalogSets, summary: { ...summarize(cards), all: { owned, total } }, ...(card ? { card: withCatalog(card) } : {}) });
  }

  app.get('/api/scan/visual-index', requireUser, (req, res) => {
    if (!visualIndex) return res.status(204).end();
    res.vary('Accept-Encoding');
    res.set('Cache-Control', 'private, no-cache').type('application/json');
    if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      res.set('Content-Encoding', 'gzip').send(compressedIndex);
    } else {
      res.send(visualIndex);
    }
  });

  app.get('/api/scan/name', requireUser, (req, res) => {
    const { name, setCode, language } = req.query;
    if (typeof name !== 'string' || name.length > 70 || !validScanTitle(name)) {
      throw new RequestError(400, 'Ingresá un nombre válido.');
    }
    const set = catalogSets.find(item => item.code === setCode);
    const catalog = riftHunt?.searchName?.(name, set?.code) ?? [];
    const localized = typeof language === 'string' && Object.hasOwn(cardReadingModels, language) && language !== 'EN'
      ? scanNames?.find(name, language, set?.code) ?? [] : [];
    const saved = language === 'JA' ? store.list(req.user.id)
      .filter(card => card.language === 'JA' && (!set || card.setCode === set.code) && scanTitleKey(card.name) === scanTitleKey(name))
      .map(({ setCode, number, name }) => ({ setCode, number, name, printedName: name })) : [];
    const matches = [...localized.map(({ language: _language, ...card }) => ({
      ...card, name: riftHunt?.lookup(card.setCode, card.number).candidates[0]?.name ?? card.printedName,
    })), ...saved, ...catalog];
    const unique = new Map();
    for (const card of matches) {
      const key = `${card.setCode}-${card.number}`;
      if (!unique.has(key)) unique.set(key, card);
    }
    res.json({ cards: [...unique.values()] });
  });

  app.get('/api/scan/card', requireUser, async (req, res) => {
    const set = catalogSets.find(item => item.code === req.query.setCode);
    const number = set && collectorNumber(set.code, req.query.number);
    if (!number) throw new RequestError(400, 'Elegí un set e ingresá un número de coleccionista válido.');
    const total = typeof req.query.total === 'string' && /^\d{1,3}$/.test(req.query.total) ? Number(req.query.total) : undefined;
    const cached = riftHunt?.scan?.(set.code, number, total) ?? riftHunt?.lookup(set.code, number);
    const catalog = !cached || (cached.state !== 'available' && config.justTcgKey)
      ? await findCatalogCard(set, number) : cached;
    const keys = new Set([`${set.code}-${number}`]);
    catalog.candidates = catalog.candidates.map(card => {
      if (!card.setCode) return card;
      keys.add(`${card.setCode}-${card.number}`);
      const unique = uniquePrinting(card);
      const hiMarketPrices = unique ? hiMarket?.quotes(card) : null;
      return { ...card, ...(hiMarketPrices?.length ? { hiMarketPrices } : {}),
        acceptsLegacy: unique && sets.some(item => item.code === card.setCode) };
    });
    const owned = store.list(req.user.id).filter(card => keys.has(`${card.setCode}-${card.number}`));
    res.json({ set, number, owned, catalog });
  });

  app.patch('/api/profile', requireUser, (req, res) => {
    res.json({ user: store.updateProfile(req.user.id, profileInput(req.body)) });
  });
  app.put('/api/preferences', requireUser, (req, res) => {
    res.json({ preferences: store.savePreferences(req.user.id, preferencesInput(req.body)) });
  });
  app.patch('/api/preferences', requireUser, (req, res) => {
    res.json({ preferences: store.saveRunePreference(req.user.id, runePreferenceInput(req.body)) });
  });
  app.put('/api/preferences/collection-view', requireUser, (req, res) => {
    res.json({ preferences: store.saveCollectionView(req.user.id, collectionViewInput(req.body)) });
  });
  app.put('/api/preferences/reading-language', requireUser, (req, res) => {
    res.json({ preferences: store.saveReadingLanguage(req.user.id, readingLanguageInput(req.body)) });
  });

  app.get('/api/collection', requireUser, (req, res) => {
    sendInventory(res, req.user.id);
  });
  app.get('/api/collection/catalog', requireUser, (req, res) => {
    const { set } = req.query;
    if (set !== undefined && !catalogSets.some(entry => entry.code === set)) {
      throw new RequestError(404, 'No encontramos ese set.');
    }
    const catalog = collectionCatalog(riftHunt, store.list(req.user.id).map(withCatalog), set);
    res.json({ ...catalog, cards: sortCatalog(catalog.cards) });
  });
  app.post('/api/collection', requireUser, (req, res) => {
    const details = cardInput(req.body);
    const candidates = riftHunt?.lookup(details.setCode, details.number).candidates ?? [];
    const printing = findPrinting(details, candidates);
    const legacyMatch = candidates.length === 1 && sets.some(set => set.code === details.setCode) ? candidates[0].id : undefined;
    const card = store.add(req.user.id, { ...details, legacyMatch }, () => {
      if (!printing && (details.printingId || candidates.length > 1)) {
        throw new RequestError(400, 'Elegí una impresión que coincida con el set y el número.');
      }
      validateFinish(details, printing);
    });
    sendInventory(res, req.user.id, card);
  });
  app.post('/api/collection/:id/movements', requireUser, (req, res) => {
    const card = store.move(req.user.id, req.params.id, moveInput(req.body), validateFinish);
    sendInventory(res, req.user.id, card);
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'No encontramos esa ruta.' }));
  app.use('/api', (error, _req, res, _next) => {
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    if (error.status === 413) return res.status(413).json({ error: 'El formulario es demasiado grande.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Revisá los datos del formulario.' });
    console.error('MyRiftBox API request failed', error.code ?? error.name);
    return res.status(500).json({ error: 'No pudimos guardar o cargar los datos. Probá de nuevo.' });
  });

  return app;
}
