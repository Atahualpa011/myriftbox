import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.js';
import { openStore } from '../server/store.js';

async function setup(t) {
  const store = openStore(':memory:');
  const profiles = new Map();
  const origin = 'http://localhost:4173';
  const app = createApp({
    store,
    config: { origin, googleClientId: 'test-client', googleSecret: 'test-client-secret', allowedEmail: 'owner@example.test' },
    exchangeForTest: (code, verifier) => {
      assert.match(verifier, /^[\w-]{43}$/);
      return profiles.get(code);
    },
  });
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

  async function google({ identity, stateChange, expect = '/', omitCookie = false } = {}) {
    const start = await req('/api/auth/google');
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
    const res = await req(callback, { cookie: omitCookie ? undefined : stateCookie });
    assert.equal(res.headers.get('location'), expect);
    return {
      cookie: res.headers.getSetCookie().find(value => value.startsWith('myriftbox_session='))?.split(';')[0],
      callback,
      stateCookie,
    };
  }
  return { req, google };
}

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
  assert.equal(store.session('test-persistent-session', 'owner@example.test').id, user.id);
  assert.equal(store.list(user.id)[0].referenceCents, 475);
  assert.equal(store.add(user.id, initial).quantity, 2);
});
