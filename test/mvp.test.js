import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { getCodeFromDeck } from '@piltoverarchive/riftbound-deck-codes';
import { createApp } from '../server/app.js';
import { openStore } from '../server/store.js';

async function setup(t, riftHunt, requestPiltover, options = {}) {
  const store = openStore(':memory:');
  const profiles = new Map();
  const origin = 'http://localhost:4173';
  const app = createApp({
    store,
    riftHunt,
    requestPiltover,
    config: { origin, googleClientId: 'test-client', googleSecret: 'test-client-secret', allowedEmails: new Set(['owner@example.test']), ...options },
    exchangeForTest: (code, verifier) => {
      assert.match(verifier, /^[\w-]{43}$/);
      return profiles.get(code);
    },
  });
  app.get('/admin', (_req, res) => res.type('html').send('<h1>Administración</h1>'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (path, { cookie, method, body, requestOrigin = origin } = {}) => fetch(base + path, {
    method,
    redirect: 'manual',
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method ? { Origin: requestOrigin } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  async function google({ identity, stateChange, expect = '/', omitCookie = false, admin = false, currentSession } = {}) {
    const start = await req('/api/auth/google' + (admin ? '?intent=admin' : ''));
    const url = new URL(start.headers.get('location'));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('redirect_uri'), origin + '/api/auth/google/callback');
    const state = url.searchParams.get('state');
    const code = randomUUID();
    profiles.set(code, {
      sub: 'owner', email: 'owner@example.test', email_verified: true, name: 'Guardiana',
      nonce: url.searchParams.get('nonce'), ...identity,
    });
    const stateCookie = start.headers.getSetCookie()[0].split(';')[0];
    const callback = `/api/auth/google/callback?code=${code}&state=${stateChange ?? state}`;
    const res = await req(callback, { cookie: omitCookie ? undefined : [stateCookie, currentSession].filter(Boolean).join('; ') });
    assert.equal(res.headers.get('location'), expect);
    return {
      cookie: res.headers.getSetCookie().find(value => value.startsWith('myriftbox_session='))?.split(';')[0],
      callback,
      stateCookie,
    };
  }
  return { req, google, store };
}

test('profile and preferences are private and survive signing in again', async t => {
  const { req, google } = await setup(t);
  const { cookie } = await google();
  const session = async sessionCookie => (await req('/api/session', { cookie: sessionCookie })).json();
  const initial = await session(cookie);
  const profile = (name, sessionCookie = cookie) => req('/api/profile', { cookie: sessionCookie, method: 'PATCH', body: { name } });
  const preferences = body => req('/api/preferences', { cookie, method: 'PUT', body });
  const runes = body => req('/api/preferences', { cookie, method: 'PATCH', body });
  const view = (collectionView, sessionCookie = cookie) => req('/api/preferences/collection-view', {
    cookie: sessionCookie, method: 'PUT', body: { collectionView },
  });
  const reading = (readingLanguage, sessionCookie = cookie) => req('/api/preferences/reading-language', {
    cookie: sessionCookie, method: 'PUT', body: { readingLanguage },
  });
  assert.equal((await req('/api/profile', { method: 'PATCH', body: { name: 'Aurora' } })).status, 401);
  assert.equal((await profile(' ')).status, 400);
  assert.equal((await preferences({ ...initial.preferences, collectionOrder: [initial.preferences.collectionOrder] })).status, 400);
  assert.equal((await (await profile(' Aurora ')).json()).user.name, 'Aurora');
  assert.equal((await runes({ runesOwned: 'true' })).status, 400);
  assert.equal((await (await runes({ runesOwned: true, initialize: true })).json()).preferences.runesOwned, true);
  assert.equal((await (await runes({ runesOwned: false, initialize: true })).json()).preferences.runesOwned, true);
  assert.equal(initial.preferences.collectionView, 'list');
  assert.equal((await view('grid', '')).status, 401);
  assert.equal((await view(['grid'])).status, 400);
  assert.equal((await (await view('grid')).json()).preferences.runesOwned, true);
  assert.equal(initial.preferences.readingLanguage, null);
  assert.equal((await reading('JA', '')).status, 401);
  assert.equal((await reading(['JA'])).status, 400);
  assert.equal((await reading('ES')).status, 400);
  assert.deepEqual((await (await reading('JA')).json()).preferences,
    { ...initial.preferences, readingLanguage: 'JA', collectionView: 'grid', runesOwned: true });
  const choice = { ...initial.preferences, cardLanguage: 'ES', runesOwned: true, collectionView: 'grid', readingLanguage: 'JA' };
  assert.deepEqual((await (await preferences({ cardLanguage: 'ES', collectionOrder: choice.collectionOrder })).json()).preferences, choice);

  const second = await google({ identity: { name: 'Google' } });
  assert.equal((await session(second.cookie)).user.name, 'Aurora');
  assert.deepEqual((await session(second.cookie)).preferences, choice);
  const runesOff = { ...choice, runesOwned: false };
  assert.deepEqual((await (await runes({ runesOwned: false })).json()).preferences, runesOff);
  assert.deepEqual((await session(second.cookie)).preferences, runesOff);
  const list = { ...runesOff, collectionView: 'list' };
  assert.deepEqual((await (await view('list', second.cookie)).json()).preferences, list);
  assert.deepEqual((await session(cookie)).preferences, list);
  assert.deepEqual((await (await reading('ZHT', second.cookie)).json()).preferences, { ...list, readingLanguage: 'ZH' });
  assert.equal((await session(cookie)).preferences.readingLanguage, 'ZH');
  const other = await google({ identity: { sub: 'other-owner' } });
  assert.equal((await session(other.cookie)).user.name, 'Guardiana');
  assert.deepEqual((await session(other.cookie)).preferences, initial.preferences);
});

test('deck lists and codes resolve alternate printings and allocate copies across sections', async t => {
  const base = { id: randomUUID(), setCode: 'OGN', number: '001', oracleId: 'champion', name: 'Annie, Fiery', type: 'Unit', edition: 'base' };
  const alternate = { ...base, id: randomUUID(), number: '001A', edition: 'alternate', name: 'Annie, Fiery (Alternate Art)', cleanName: base.name };
  const rune = { ...base, id: randomUUID(), number: '007', oracleId: 'rune', name: 'Fury Rune', type: 'Rune' };
  const { req, google, store } = await setup(t, { deckCatalog: () => [[base], [alternate], [rune]] });
  const { cookie } = await google();
  const { user } = await (await req('/api/session', { cookie })).json();
  const ownerCard = store.add(user.id, { ...alternate, printingId: alternate.id, language: 'ES', finish: 'foil', quantity: 2, operationId: randomUUID(), referenceCents: null });
  const post = (path, body) => req(path, { method: 'POST', cookie, body });
  const source = 'Sideboard:\n1 Annie, Fiery\nMainDeck:\n2 Annie, Fiery OGN 1\nRunes:\n6 Fury Rune\n2 Carta inventada\nrenglón inválido';
  const preview = await (await post('/api/decks/preview', { source })).json();
  assert.deepEqual(preview.totals, { required: 11, owned: 2, missing: 7, pending: 2 });
  assert.deepEqual(preview.rows.filter(row => row.issue).map(row => row.issue), ['unknown', 'invalid']);
  assert.equal(preview.rows.find(row => row.section === 'sideboard').missing, 1);
  assert.equal(preview.rows.find(row => row.section === 'runes' && !row.issue).code, 'OGN-007');

  const code = getCodeFromDeck([{ cardCode: 'OGN-001', count: 2 }, { cardCode: 'OGN-007', count: 6 }], [{ cardCode: 'OGN-001', count: 1 }], 'OGN-001');
  const decoded = await (await post('/api/decks/preview', { source: code })).json();
  assert.equal(decoded.format, 'code');
  assert.equal(decoded.totals.required, 9);
  assert.equal(decoded.totals.owned, 2);
  assert.equal(decoded.rows.find(row => row.section === 'champion').quantity, 1);
  assert.equal((await post('/api/decks/preview', { source: 'AAAAAAAAA' })).status, 400);

  const input = { id: randomUUID(), name: 'Mazo de prueba', source };
  for (let attempts = 0; attempts < 2; attempts++) assert.equal((await post('/api/decks', input)).status, 201);
  store.move(user.id, ownerCard.id, { kind: 'sale', quantity: 1, operationId: randomUUID() });
  const { decks } = await (await req('/api/decks', { cookie })).json();
  assert.equal(decks.length, 1);
  assert.equal(decks[0].totals.owned, 1);
  const other = (await google({ identity: { sub: 'another' } })).cookie;
  assert.deepEqual(await (await req('/api/decks', { cookie: other })).json(), { decks: [] });
  const path = `/api/decks/${input.id}`;
  assert.equal((await req(path, { cookie: other, method: 'DELETE' })).status, 404);
  const updated = await req(path, { cookie, method: 'PATCH', body: { name: 'Corregido', source: '1 OGN-001' } });
  assert.equal((await updated.json()).deck.totals.missing, 0);
  assert.equal((await req(path, { cookie, method: 'DELETE' })).status, 204);
});

test('deck import recognizes decorated rune headings and counts basic runes by domain across sets', async t => {
  const fury = { id: randomUUID(), setCode: 'OGN', number: '007', name: 'Fury Rune', oracleId: 'fury-origins', type: 'Rune' };
  const reprint = { ...fury, id: randomUUID(), setCode: 'RAD', number: 'R01', oracleId: 'fury-radiance' };
  const calm = { ...fury, id: randomUUID(), name: 'Calm Rune', number: '042', oracleId: 'calm' };
  const battlefield = { ...fury, id: randomUUID(), name: 'Campo de prueba', number: '276', oracleId: 'field', type: 'Battlefield' };
  const { req, google, store } = await setup(t, { deckCatalog: () => [[fury], [reprint], [calm], [battlefield]] });
  const { cookie } = await google();
  const { user } = await (await req('/api/session', { cookie })).json();
  store.add(user.id, { ...reprint, printingId: reprint.id, language: 'EN', finish: 'foil', quantity: 3, operationId: randomUUID(), referenceCents: null });
  store.add(user.id, { setCode: 'SFD', number: '099', name: 'Runa roja', language: 'ES', finish: 'normal', quantity: 2, operationId: randomUUID(), referenceCents: null });
  const source = 'Battlefield:\n1 OGN-276\n2 OGN-007\n**Runas (8/12):**\n2 Runa de la furia\n3 RAD-R01\n1 verde';
  const preview = async (source, format) => (await req('/api/decks/preview', {
    method: 'POST', cookie, body: { source, format },
  })).json();
  const list = await preview(source, 'list');
  assert.deepEqual(list.totals, { required: 9, owned: 5, missing: 4, pending: 0 });
  assert.deepEqual(list.rows.filter(row => row.section === 'battlefields').map(row => row.code), ['OGN-276']);
  assert.deepEqual(list.rows.filter(row => row.section === 'runes').map(row => [row.quantity, row.owned, row.missing]), [
    [4, 4, 0], [3, 1, 2], [1, 0, 1],
  ]);
  const code = getCodeFromDeck([{ cardCode: 'OGN-007', count: 6 }], []);
  const decoded = await preview(code, 'code');
  assert.deepEqual(decoded.totals, { required: 6, owned: 5, missing: 1, pending: 0 });
  assert.equal(decoded.rows[0].section, 'runes');
  assert.deepEqual((await preview('Battlefields:\n1 OGN-276\n12 Runas:\n3 Runa roja')).totals,
    { required: 4, owned: 3, missing: 1, pending: 0 });
});

test('Piltover links preview the same deck as a list and save a local copy', async t => {
  const id = randomUUID();
  const lookup = `https://piltoverarchive.com/api/external/v1/decks/${id}?expand=cards`;
  const rune = { id: randomUUID(), setCode: 'OGN', number: '007', oracleId: 'fury', name: 'Fury Rune', type: 'Rune' };
  const legend = { id: randomUUID(), setCode: 'OGN', number: '301', oracleId: 'legend', name: 'Leyenda ficticia', type: 'Legend' };
  const deck = { name: 'Mazo compartido', status: 'unlisted', legend: { name: legend.name, variantNumber: 'OGN-301' },
    runes: [{ quantity: 3 }], maindeck: [{ quantity: 1 }],
    expandedCards: {
      runes: [{ variantNumber: 'OGN-007', card: { name: rune.name }, quantity: 3 }],
      maindeck: [{ variantNumber: 'LGC-010', card: { name: 'Carta futura' }, quantity: 1 }],
    },
  };
  let calls = 0;
  let fixture = Response.json(deck);
  const { req, google, store } = await setup(t, { deckCatalog: () => [[rune], [legend]] }, (url, options) => {
    assert.equal(url, lookup);
    assert.equal(options.redirect, 'error');
    calls++;
    return fixture;
  });
  const { cookie } = await google();
  const { user } = await (await req('/api/session', { cookie })).json();
  store.add(user.id, { ...rune, printingId: rune.id, language: 'EN', finish: 'normal', quantity: 2, operationId: randomUUID(), referenceCents: null });
  const source = `https://piltoverarchive.com/decks/view/${id}?source=share`;
  const preview = (source, cookie) => req('/api/decks/preview', { method: 'POST', cookie, body: { format: 'link', source } });
  assert.equal((await preview(source)).status, 401);
  assert.equal((await preview(`https://example.test/decks/${id}`, cookie)).status, 400);
  assert.equal(calls, 0);
  const result = await (await preview(source, cookie)).json();
  assert.equal(result.suggestedName, deck.name);
  assert.deepEqual(result.totals, { required: 5, owned: 2, missing: 2, pending: 1 });
  assert.equal(result.rows.find(row => row.section === 'runes').missing, 1);
  assert.equal(result.rows.find(row => row.issue).code, 'LGC-010');
  assert.match(result.source, /^Legend:\n1 Leyenda ficticia OGN-301/);
  fixture = new Response(null, { status: 404 });
  assert.equal((await preview(`https://piltoverarchive.com/decks/${id}`, cookie)).status, 404);
  const saved = await req('/api/decks', { method: 'POST', cookie, body: { id: randomUUID(), name: result.suggestedName, source: result.source } });
  assert.equal(saved.status, 201);
  const { decks } = await (await req('/api/decks', { cookie })).json();
  assert.deepEqual(decks[0].totals, result.totals);
  assert.equal(calls, 2);
});

test('Google callback requires a bound, unused state, a nonce and the enabled account', async t => {
  const { req, google } = await setup(t);
  assert.equal((await req('/api/collection')).status, 401);
  await google({ identity: { email: 'visitor@example.test' }, expect: '/?login=restricted' });
  await google({ identity: { email_verified: false }, expect: '/?login=restricted' });
  await google({ identity: { nonce: 'bad' }, expect: '/?login=invalid' });
  await google({ stateChange: 'bad', expect: '/?login=expired' });
  await google({ omitCookie: true, expect: '/?login=expired' });
  const { cookie, callback, stateCookie } = await google();
  assert.ok(cookie);
  const session = await req('/api/session', { cookie });
  assert.equal(session.headers.get('cache-control'), 'no-store');
  assert.equal((await session.json()).user.name, 'Guardiana');
  assert.equal((await req(callback, { cookie: stateCookie })).headers.get('location'), '/?login=expired');
  assert.equal((await req('/api/auth/logout', { cookie, method: 'POST', requestOrigin: 'https://outside.example' })).status, 403);
  assert.equal((await req('/api/auth/logout', { cookie, method: 'POST' })).status, 204);
  assert.equal((await req('/api/collection', { cookie })).status, 401);
});

test('invited Google accounts sign in to their own inventory and removed accounts lose access', async t => {
  const allowed = new Set(['owner@example.test', 'friend@example.test']);
  const { req, google } = await setup(t, undefined, undefined, { allowedEmails: allowed });
  const owner = await google();
  const invited = await google({ identity: { sub: 'friend', email: ' Friend@Example.test ' } });
  const session = async ({ cookie }) => (await req('/api/session', { cookie })).json();
  const ownerProfile = (await session(owner)).user;
  const friendProfile = (await session(invited)).user;
  assert.notEqual(friendProfile.id, ownerProfile.id);
  assert.deepEqual(Object.keys(friendProfile).sort(), ['id', 'name']);
  assert.equal((await req('/api/collection', {
    method: 'POST', cookie: owner.cookie, body: {
      name: 'Carta de prueba', setCode: 'OGN', number: '011', language: 'EN', finish: 'normal', quantity: 1, operationId: randomUUID(),
    },
  })).status, 200);
  assert.deepEqual((await (await req('/api/collection', { cookie: invited.cookie })).json()).cards, []);
  await google({ identity: { sub: 'outsider', email: 'outsider@example.test' }, expect: '/?login=restricted' });
  allowed.delete('friend@example.test');
  assert.equal((await session(invited)).user, null);
  assert.equal((await req('/api/collection', { cookie: invited.cookie })).status, 401);
  assert.deepEqual((await session(owner)).user, ownerProfile);
});

test('public sign-in accepts a new verified Google account without an allowlist', async t => {
  const { req, google } = await setup(t, undefined, undefined, { allowedEmails: new Set(), allowAnyGoogleAccount: true });
  await google({ identity: { email: 'unverified@example.test', email_verified: false }, expect: '/?login=restricted' });
  await google({ identity: { email: '' }, expect: '/?login=restricted' });
  const { cookie: first } = await google({ identity: { sub: 'first', email: 'first@example.test' } });
  const { cookie: second } = await google({ identity: { sub: 'second', email: 'second@example.test' } });
  const saved = await req('/api/decks', {
    method: 'POST', cookie: first, body: { id: randomUUID(), name: 'Mazo propio', source: '3 Fury Rune' },
  });
  assert.equal(saved.status, 201);
  assert.deepEqual(await (await req('/api/decks', { cookie: second })).json(), { decks: [] });
  const session = await (await req('/api/session', { cookie: second })).json();
  assert.deepEqual(Object.keys(session.user).sort(), ['id', 'name']);
  assert.equal((await req('/api/decks')).status, 401);
});

test('admin access requires a fresh Google login with both the owner email and subject', async t => {
  const { req, google, store } = await setup(t, undefined, undefined, {
    allowAnyGoogleAccount: true, adminEmail: 'owner@example.test', adminGoogleSubject: 'owner',
  });
  const query = (cookie, body = {}) => req('/api/admin/query', { cookie, method: 'POST', body });
  assert.equal((await req('/admin')).headers.get('location'), '/api/auth/google?intent=admin');
  assert.equal((await query()).status, 401);
  const ordinary = await google();
  assert.equal((await query(ordinary.cookie)).status, 401);
  const other = await google({ identity: { sub: 'other', email: 'friend@example.test', name: 'Visitante' } });
  assert.equal((await req('/admin', { cookie: other.cookie })).status, 403);
  assert.equal((await query(other.cookie)).status, 403);
  await google({ admin: true, identity: { sub: 'other' }, expect: '/admin?access=retry' });
  await google({ admin: true, identity: { email: 'different@example.test' }, expect: '/admin?access=retry' });
  await google({ admin: true, identity: { email_verified: false }, expect: '/admin?access=retry' });
  const admin = await google({ admin: true, currentSession: ordinary.cookie, expect: '/admin' });
  assert.ok(admin.cookie);
  assert.notEqual(admin.cookie, ordinary.cookie);
  assert.equal((await (await req('/api/session', { cookie: ordinary.cookie })).json()).user, null);
  const page = await req('/admin', { cookie: admin.cookie });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
  const privateData = await query(admin.cookie);
  assert.equal(privateData.headers.get('cache-control'), 'no-store');
  const overview = await privateData.json();
  assert.equal(overview.summary.accounts, 2);
  assert.equal(overview.summary.leads, 1);
  assert.equal(overview.summary.recentAccounts, 2);
  assert.ok(overview.accessExpiresAt > Date.now());
  const { accounts, total } = await (await query(admin.cookie, { view: 'leads', q: 'FRIEND' })).json();
  assert.equal(total, 1);
  assert.equal(accounts[0].email, 'friend@example.test');
  assert.equal(accounts[0].activated, 0);
  assert.deepEqual(Object.keys(accounts[0]).sort(), ['activated', 'createdAt', 'email', 'lastLoginAt', 'name']);
  const deck = await req('/api/decks', { cookie: other.cookie, method: 'POST', body: {
    id: randomUUID(), name: 'Mazo de prueba', source: '3 Fury Rune',
  } });
  assert.equal(deck.status, 201);
  const activity = await (await query(admin.cookie, { view: 'leads' })).json();
  assert.equal(activity.accounts[0].activated, 1);
  assert.equal(activity.summary.decks, 1);
  assert.equal((await query(admin.cookie, { page: 0 })).status, 400);
  assert.equal((await req('/api/admin/query', { method: 'POST', body: {}, cookie: admin.cookie, requestOrigin: 'https://outside.example' })).status, 403);
  const adminProfile = (await (await req('/api/session', { cookie: admin.cookie })).json()).user;
  store.createSession(adminProfile.id, 'expired-elevation', Date.now() + 60_000, { adminUntil: Date.now() - 10 });
  assert.equal((await query('myriftbox_session=expired-elevation')).status, 401);
  assert.equal((await req('/api/auth/logout', { method: 'POST', cookie: admin.cookie })).status, 204);
  assert.equal((await query(admin.cookie)).status, 401);
});

test('accounts from older installations keep their identity and have no invented signup date', t => {
  const directory = mkdtempSync(join(tmpdir(), 'myriftbox-legacy-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'legacy.sqlite');
  const previous = new DatabaseSync(path);
  previous.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL) STRICT;
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL) STRICT;
    CREATE TABLE oauth_requests (state_hash TEXT PRIMARY KEY, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;
    CREATE TABLE user_preferences (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      card_language TEXT NOT NULL, collection_order TEXT NOT NULL, runes_owned INTEGER,
      collection_view TEXT NOT NULL DEFAULT 'list' CHECK (collection_view IN ('list', 'grid'))) STRICT;
    INSERT INTO users VALUES ('legacy', 'old-subject', 'legacy@example.test', 'Perfil anterior');
    INSERT INTO user_preferences VALUES ('legacy', 'ZH', 'price', 1, 'grid');`);
  previous.close();
  const store = openStore(path);
  try {
    const user = store.userFromGoogle({ sub: 'old-subject', email: 'legacy@example.test', name: 'Google' });
    assert.equal(user.id, 'legacy');
    const { accounts } = store.adminAccounts('legacy', null, 25, 0);
    assert.equal(accounts[0].createdAt, null);
    assert.ok(accounts[0].lastLoginAt <= Date.now());
    assert.equal(accounts[0].name, 'Perfil anterior');
    assert.deepEqual(store.preferences(user.id), {
      cardLanguage: 'ZH', collectionOrder: 'price', runesOwned: true, collectionView: 'grid', readingLanguage: null,
    });
    const rollback = new DatabaseSync(path);
    try {
      rollback.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('previous-version-session', user.id, Date.now() + 60_000);
      rollback.prepare('INSERT INTO oauth_requests VALUES (?, ?, ?, ?)').run('previous-version-state', 'nonce', 'verifier', Date.now() + 60_000);
    } finally {
      rollback.close();
    }
  } finally {
    store.close();
  }
});

test('collection isolates accounts and progress counts base numbers while keeping each variant', async t => {
  const { req, google } = await setup(t);
  const { cookie } = await google();
  const { cookie: other } = await google({ identity: { sub: 'separate-account' } });
  const first = {
    name: 'Brasa errante', setCode: 'OGN', number: 'OGN-021/298', language: 'EN', finish: 'normal',
    quantity: 2, referenceCents: 420, operationId: randomUUID(),
  };
  const add = (body, session = cookie) => req('/api/collection', { cookie: session, method: 'POST', body });
  const firstResult = await (await add(first)).json();
  const { card } = firstResult;
  assert.equal(card.number, '021');
  assert.equal(firstResult.summary.estimatedCents, 840);
  assert.equal((await (await add(first)).json()).summary.copies, 2);
  assert.equal((await add({ ...first, quantity: 3 })).status, 409);

  const second = { ...first, number: '21a', finish: 'foil', referenceCents: null, quantity: 1, operationId: randomUUID() };
  const result = await (await add(second)).json();
  assert.equal(result.summary.copies, 3);
  assert.equal(result.summary.unpricedCopies, 1);
  assert.equal(result.summary.sets[0].owned, 1);
  const others = await (await req('/api/collection', { cookie: other })).json();
  assert.deepEqual(others.cards, []);
  const move = (body, session = cookie) => req(`/api/collection/${card.id}/movements`, { cookie: session, method: 'POST', body });
  assert.equal((await move({ kind: 'sale', quantity: 1, operationId: randomUUID() }, other)).status, 404);
  const sale = { kind: 'sale', quantity: 2, operationId: randomUUID() };
  assert.equal((await (await move(sale)).json()).summary.copies, 1);
  assert.equal((await (await move(sale)).json()).summary.copies, 1);
  assert.equal((await move({ ...sale, operationId: randomUUID() })).status, 409);
  const remove = await req(`/api/collection/${result.card.id}/movements`, {
    cookie, method: 'POST', body: { kind: 'remove', quantity: 1, operationId: randomUUID() },
  });
  const empty = await remove.json();
  assert.equal(empty.summary.sets[0].owned, 0);
  assert.equal(empty.summary.estimatedCents, null);
});

test('the collection catalog counts each printing once and marks only the owner’s copies', async t => {
  const base = { id: randomUUID(), name: 'Carta base', setCode: 'OGN', number: '021' };
  const alternate = { ...base, id: randomUUID(), name: 'Carta alterna', number: '021A', type: 'Battlefield' };
  const promo = { id: randomUUID(), name: 'Carta promo', setCode: 'PR', number: '001' };
  const catalog = [base, alternate, promo];
  const { req, google, store } = await setup(t, {
    deckCatalog: () => catalog.map(row => [row]), price: () => null,
    lookup: (set, number) => ({ candidates: catalog.filter(row => row.setCode === set && row.number === number) }),
    artPrinting: card => card.number === '021' ? base.id : null,
  });
  const { cookie } = await google();
  const { user } = await (await req('/api/session', { cookie })).json();
  function add(card, language, quantity, printingId) {
    return store.add(user.id, { ...card, language, quantity, printingId, finish: 'normal',
      referenceCents: language === 'EN' && card.number === '021' ? 250 : null, operationId: randomUUID() });
  }
  add(base, 'EN', 2, base.id);
  add(base, 'ES', 1);
  add({ ...base, name: 'Carta manual', number: '099' }, 'EN', 1);

  const path = '/api/collection/catalog';
  assert.equal((await req(path)).status, 401);
  assert.equal((await req(`${path}?set=LGC`, { cookie })).status, 404);
  const { summary } = await (await req('/api/collection', { cookie })).json();
  assert.deepEqual(summary.all, { owned: 2, total: 4 });
  assert.equal(summary.sets.find(entry => entry.code === 'OGN').estimatedCents, 500);
  const set = await (await req(`${path}?set=OGN`, { cookie })).json();
  assert.equal(set.total, 3);
  assert.deepEqual(set.cards.map(card => [card.number, card.quantity]), [['021', 3], ['021A', 0], ['099', 1]]);
  assert.equal(set.cards[0].estimatedCents, 500);
  assert.equal(set.cards[0].unpricedCopies, 1);
  assert.equal(set.cards[0].variantIds.length, 2);
  assert.equal(set.cards[1].landscape, true);
  assert.equal((await req(`/api/collection/${set.cards[0].variantIds[0]}`, {
    method: 'PATCH', cookie, body: { name: 'Otro nombre', referenceCents: 99 },
  })).status, 404);
  const all = await (await req(path, { cookie })).json();
  assert.equal(all.cards.at(-1).id, promo.id);
  const { cookie: other } = await google({ identity: { sub: 'other-collection' } });
  const otherView = await (await req(path, { cookie: other })).json();
  assert.equal(otherView.owned, 0);
  assert.ok(otherView.cards.every(card => card.estimatedCents === 0 && card.variantIds.length === 0));
  assert.equal(otherView.total, 3);
});

test('the collection, prices and session survive reopening the SQLite file', t => {
  const directory = mkdtempSync(join(tmpdir(), 'myriftbox-'));
  const filename = join(directory, 'inventory.sqlite');
  let store = openStore(filename);
  t.after(() => {
    store.close();
    rmSync(filename);
    rmdirSync(directory);
  });
  const user = store.userFromGoogle({ sub: 'owner', email: 'owner@example.test', name: 'Guardiana' });
  const initial = {
    operationId: randomUUID(), setCode: 'OGN', number: '021', name: 'Brasa errante', language: 'EN',
    finish: 'foil', quantity: 2, referenceCents: null,
  };
  const card = store.add(user.id, initial);
  store.edit(user.id, card.id, { name: 'Brasa errante', referenceCents: 475 });
  store.createSession(user.id, 'test-persistent-session', Date.now() + 60000);
  store.close();
  store = openStore(filename);
  assert.equal(store.session('test-persistent-session').id, user.id);
  assert.equal(store.list(user.id)[0].referenceCents, 475);
  assert.equal(store.add(user.id, initial).quantity, 2);
});

test('collection enforces known finishes per printing without changing earlier copies', async t => {
  const makePrinting = (number, finishes, name = 'Carta de prueba') => ({
    id: randomUUID(), setCode: 'OGN', number, name, finishes, prices: [],
  });
  const normal = makePrinting('021', ['normal']);
  const foil = makePrinting('022', ['foil']);
  const both = makePrinting('023', ['normal', 'foil']);
  const alternate = makePrinting('024', ['foil'], 'Arte alternativo');
  const base = makePrinting('024', ['normal']);
  const uncatalogued = makePrinting('025', []);
  const printings = [normal, foil, both, base, alternate, uncatalogued];
  const { req, google, store } = await setup(t, {
    lookup: (setCode, number) => ({ state: 'available', candidates: printings.filter(card => card.setCode === setCode && card.number === number) }),
    price: () => null,
  });
  const { cookie } = await google();
  const input = { name: normal.name, setCode: normal.setCode, number: normal.number,
    quantity: 1, language: 'EN', finish: 'normal', operationId: randomUUID() };
  const add = (data = {}) => req('/api/collection', { cookie, method: 'POST', body: { ...input, operationId: randomUUID(), ...data } });
  assert.equal((await add({ finish: 'foil' })).status, 400);
  assert.equal((await add({ printingId: normal.id, finish: 'otro' })).status, 400);
  const allowed = await (await add({ operationId: input.operationId })).json();
  assert.equal(allowed.card.finish, 'normal');
  assert.deepEqual(allowed.card.availableFinishes, ['normal']);
  assert.equal((await add({ number: foil.number })).status, 400);
  assert.equal((await add({ number: foil.number, finish: 'foil' })).status, 200);
  assert.equal((await add({ number: both.number })).status, 200);
  assert.equal((await add({ number: both.number, finish: 'foil' })).status, 200);
  assert.equal((await add({ number: base.number })).status, 400);
  assert.equal((await add({ number: base.number, printingId: base.id, finish: 'foil' })).status, 400);
  assert.equal((await add({ number: alternate.number, printingId: alternate.id, finish: 'foil' })).status, 200);
  assert.equal((await add({ number: uncatalogued.number, finish: 'otro' })).status, 200);

  const { user } = await (await req('/api/session', { cookie })).json();
  const earlier = store.add(user.id, { ...input, operationId: randomUUID(), finish: 'foil', quantity: 2, referenceCents: null, printingId: normal.id });
  const move = kind => req('/api/collection/' + earlier.id + '/movements', {
    cookie, method: 'POST', body: { kind, quantity: 1, operationId: randomUUID() },
  });
  assert.equal((await move('add')).status, 400);
  const sold = await (await move('sale')).json();
  assert.equal(sold.card.quantity, 1);

  normal.finishes = ['foil'];
  const retried = await add({ operationId: input.operationId });
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).card.quantity, 1);
});
