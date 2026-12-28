import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { defaultPreferences } from '../shared/account.js';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const digest = value => createHash('sha256').update(value).digest('hex');
const cardColumns = `id, set_code AS setCode, collector_number AS number, name, language, finish,
  quantity, reference_cents AS referenceCents, reference_at AS referenceAt, printing_id AS printingId`;

const cardSchema = table => `CREATE TABLE IF NOT EXISTS ${table} (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_code TEXT NOT NULL, collector_number TEXT NOT NULL, name TEXT NOT NULL,
  language TEXT NOT NULL, finish TEXT NOT NULL, quantity INTEGER NOT NULL CHECK (quantity BETWEEN 0 AND 9999),
  reference_cents INTEGER CHECK (reference_cents >= 0), reference_at TEXT, printing_id TEXT NOT NULL DEFAULT '',
  UNIQUE (owner_id, set_code, collector_number, language, finish, printing_id)
) STRICT;`;

function migrateCardPrintings(db) {
  const changed = () => db.prepare('PRAGMA table_info(cards)').all().some(column => column.name === 'printing_id');
  if (changed()) return;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    if (!changed()) {
      db.exec(`${cardSchema('cards_with_printings')}
        INSERT INTO cards_with_printings SELECT cards.*, '' FROM cards;
        DROP TABLE cards;
        ALTER TABLE cards_with_printings RENAME TO cards;
      `);
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Card printing migration failed integrity check');
    }
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

const runePreferenceColumn = 'runes_owned INTEGER CHECK (runes_owned IN (0, 1))';
const collectionViewColumn = "collection_view TEXT NOT NULL DEFAULT 'list' CHECK (collection_view IN ('list', 'grid'))";

function migrateAccountColumns(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('PRAGMA table_info(users)').all();
    for (const column of ['created_at', 'last_login_at']) {
      if (!existing.some(entry => entry.name === column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} INTEGER`);
    }
    const preferences = db.prepare('PRAGMA table_info(user_preferences)').all();
    if (!preferences.some(column => column.name === 'runes_owned')) {
      db.exec(`ALTER TABLE user_preferences ADD COLUMN ${runePreferenceColumn}`);
    }
    if (!preferences.some(column => column.name === 'collection_view')) {
      db.exec(`ALTER TABLE user_preferences ADD COLUMN ${collectionViewColumn}`);
    }
    if (!preferences.some(column => column.name === 'reading_language')) {
      db.exec('ALTER TABLE user_preferences ADD COLUMN reading_language TEXT');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL,
      created_at INTEGER, last_login_at INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      card_language TEXT NOT NULL, collection_order TEXT NOT NULL, ${runePreferenceColumn}, ${collectionViewColumn},
      reading_language TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS decks (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL, name TEXT NOT NULL, source TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS oauth_requests (
      state_hash TEXT PRIMARY KEY, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admin_oauth_requests (
      state_hash TEXT PRIMARY KEY REFERENCES oauth_requests(state_hash) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS price_cache (
      provider TEXT PRIMARY KEY, snapshot TEXT NOT NULL
    ) STRICT;
    ${cardSchema('cards')}
    CREATE TABLE IF NOT EXISTS movements (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      operation_id TEXT NOT NULL, signature TEXT NOT NULL,
      card_id TEXT NOT NULL REFERENCES cards(id), kind TEXT NOT NULL CHECK (kind IN ('add','remove','sale')),
      quantity INTEGER NOT NULL CHECK (quantity > 0), created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, operation_id)
    ) STRICT;
  `);
  migrateCardPrintings(db);
  migrateAccountColumns(db);

  const readPreferences = db.prepare(`SELECT card_language AS cardLanguage, collection_order AS collectionOrder,
    runes_owned AS runesOwned, collection_view AS collectionView, reading_language AS readingLanguage
    FROM user_preferences WHERE user_id = ?`);
  function preferences(id) {
    const row = readPreferences.get(id);
    return row && { ...row, runesOwned: row.runesOwned === null ? null : Boolean(row.runesOwned) };
  }

  const findCard = db.prepare(`SELECT ${cardColumns} FROM cards WHERE owner_id = ? AND id = ?`);
  const findVariant = db.prepare(`SELECT ${cardColumns} FROM cards WHERE owner_id = ?
    AND set_code = ? AND collector_number = ? AND language = ? AND finish = ? AND printing_id = ?`);
  const findMovement = db.prepare('SELECT signature, card_id FROM movements WHERE owner_id = ? AND operation_id = ?');
  const addMovement = db.prepare('INSERT INTO movements VALUES (?, ?, ?, ?, ?, ?, ?)');
  const setQuantity = db.prepare('UPDATE cards SET quantity = ? WHERE owner_id = ? AND id = ?');
  const insertCard = db.prepare('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const assignPrinting = db.prepare('UPDATE cards SET printing_id = ? WHERE owner_id = ? AND id = ?');
  const setDetails = db.prepare('UPDATE cards SET name = ?, reference_cents = ?, reference_at = ? WHERE owner_id = ? AND id = ?');
  const deckColumns = 'id, name, source, updated_at AS updatedAt';
  const findDeck = db.prepare(`SELECT ${deckColumns} FROM decks WHERE owner_id = ? AND id = ?`);

  function ensureCard(owner, id) {
    const card = findCard.get(owner, id);
    if (!card) throw new RequestError(404, 'Esa carta no está en tu colección.');
    return card;
  }

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function record(owner, operation, kind, quantity, details, apply) {
    const signature = digest(JSON.stringify([kind, quantity, details]));
    return transaction(() => {
      const previous = findMovement.get(owner, operation);
      if (previous) {
        if (previous.signature !== signature) throw new RequestError(409, 'Ese movimiento ya se usó. Volvé a abrir el formulario.');
        return ensureCard(owner, previous.card_id);
      }
      const now = new Date().toISOString();
      const id = apply(now);
      addMovement.run(owner, operation, signature, id, kind, quantity, now);
      return ensureCard(owner, id);
    });
  }

  function readSnapshot(provider) {
    const entry = db.prepare('SELECT snapshot FROM price_cache WHERE provider = ?').get(provider);
    return entry ? JSON.parse(entry.snapshot) : null;
  }

  function writeSnapshot(provider, snapshot) {
    db.prepare(`INSERT INTO price_cache (provider, snapshot) VALUES (?, ?)
      ON CONFLICT(provider) DO UPDATE SET snapshot = excluded.snapshot`).run(provider, JSON.stringify(snapshot));
  }

  return {
    close: () => db.close(),
    readSnapshot,
    writeSnapshot,
    readRiftHunt: () => readSnapshot('rifthunt'),
    writeRiftHunt: snapshot => writeSnapshot('rifthunt', snapshot),
    list: owner => db.prepare(`SELECT ${cardColumns} FROM cards WHERE owner_id = ? AND quantity > 0
      ORDER BY name COLLATE NOCASE, set_code, collector_number, language, finish`).all(owner),
    nonEnglishCardCodes: () => db.prepare(`SELECT DISTINCT set_code AS setCode, collector_number AS number
      FROM cards WHERE quantity > 0 AND language IN ('ZH', 'ZHS', 'ZHT', 'KO', 'FR', 'JA', 'ES')`).all(),
    listDecks: owner => db.prepare(`SELECT ${deckColumns} FROM decks WHERE owner_id = ? ORDER BY updated_at DESC, id`).all(owner),
    saveDeck(owner, { id, name, source }) {
      const deck = db.prepare(`INSERT INTO decks VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${deckColumns}`)
        .get(owner, id, name, source, new Date().toISOString()) ?? findDeck.get(owner, id);
      if (deck?.name !== name || deck.source !== source) throw new RequestError(409, 'Ese mazo ya existe. Volvé a abrir el importador.');
      return deck;
    },
    updateDeck(owner, id, name, source) {
      const deck = db.prepare(`UPDATE decks SET name = ?, source = COALESCE(?, source), updated_at = ?
        WHERE owner_id = ? AND id = ? RETURNING ${deckColumns}`).get(name, source ?? null, new Date().toISOString(), owner, id);
      if (!deck) throw new RequestError(404, 'Ese mazo no está guardado.');
      return deck;
    },
    deleteDeck(owner, id) {
      if (!db.prepare('DELETE FROM decks WHERE owner_id = ? AND id = ?').run(owner, id).changes) {
        throw new RequestError(404, 'Ese mazo no está guardado.');
      }
    },
    add(owner, data, validate) {
      const { operationId, setCode, number, name, language, finish, quantity, referenceCents, printingId, legacyMatch } = data;
      const identity = [owner, setCode, number, language, finish];
      const details = [setCode, number, name, language, finish, referenceCents];
      if (printingId) details.push(printingId);
      const resolvedPrinting = printingId || legacyMatch || '';
      return record(owner, operationId, 'add', quantity, details, now => {
        validate?.();
        const existing = findVariant.get(...identity, resolvedPrinting)
          ?? (legacyMatch && resolvedPrinting ? findVariant.get(...identity, '') : null);
        if (existing) {
          const total = existing.quantity + quantity;
          if (total > 9999) throw new RequestError(409, 'El máximo por variante es 9.999 copias.');
          setQuantity.run(total, owner, existing.id);
          if (!existing.printingId && resolvedPrinting) assignPrinting.run(resolvedPrinting, owner, existing.id);
          if (referenceCents !== null) setDetails.run(existing.name, referenceCents, now, owner, existing.id);
          return existing.id;
        }
        const id = randomUUID();
        insertCard.run(id, owner, setCode, number, name, language, finish, quantity, referenceCents, referenceCents === null ? null : now, resolvedPrinting);
        return id;
      });
    },
    move(owner, id, { operationId, kind, quantity }, validateAdd) {
      return record(owner, operationId, kind, quantity, id, () => {
        const card = ensureCard(owner, id);
        if (kind === 'add') validateAdd?.(card);
        const total = card.quantity + (kind === 'add' ? quantity : -quantity);
        if (total < 0) throw new RequestError(409, `Ahora tenés ${card.quantity} copias de esa variante.`);
        if (total > 9999) throw new RequestError(409, 'El máximo por variante es 9.999 copias.');
        setQuantity.run(total, owner, id);
        return id;
      });
    },
    edit(owner, id, { name, referenceCents }) {
      return transaction(() => {
        const card = ensureCard(owner, id);
        const when = referenceCents === card.referenceCents ? card.referenceAt
          : referenceCents === null ? null : new Date().toISOString();
        setDetails.run(name, referenceCents, when, owner, id);
        return ensureCard(owner, id);
      });
    },
    userFromGoogle({ sub, email, name }) {
      const now = Date.now();
      return db.prepare(`INSERT INTO users(id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, last_login_at = excluded.last_login_at
        RETURNING id, name`).get(randomUUID(), sub, email, name, now, now);
    },
    updateProfile(id, name) {
      return db.prepare('UPDATE users SET name = ? WHERE id = ? RETURNING id, name').get(name, id);
    },
    preferences,
    savePreferences(id, { cardLanguage, collectionOrder }) {
      db.prepare(`INSERT INTO user_preferences (user_id, card_language, collection_order) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET card_language = excluded.card_language, collection_order = excluded.collection_order`)
        .run(id, cardLanguage, collectionOrder);
      return preferences(id);
    },
    saveRunePreference(id, { runesOwned, initialize }) {
      const { cardLanguage, collectionOrder } = defaultPreferences;
      db.prepare(`INSERT INTO user_preferences (user_id, card_language, collection_order, runes_owned) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET runes_owned = excluded.runes_owned
        WHERE NOT ? OR user_preferences.runes_owned IS NULL`).run(id, cardLanguage, collectionOrder, Number(runesOwned), Number(initialize));
      return preferences(id);
    },
    saveCollectionView(id, collectionView) {
      const { cardLanguage, collectionOrder } = defaultPreferences;
      db.prepare(`INSERT INTO user_preferences (user_id, card_language, collection_order, collection_view) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET collection_view = excluded.collection_view`)
        .run(id, cardLanguage, collectionOrder, collectionView);
      return preferences(id);
    },
    saveReadingLanguage(id, readingLanguage) {
      const { cardLanguage, collectionOrder } = defaultPreferences;
      db.prepare(`INSERT INTO user_preferences (user_id, card_language, collection_order, reading_language) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET reading_language = excluded.reading_language`)
        .run(id, cardLanguage, collectionOrder, readingLanguage);
      return preferences(id);
    },
    createSession(user, raw, expires, { previous, adminUntil = null } = {}) {
      transaction(() => {
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
        if (previous) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(previous));
        const hash = digest(raw);
        db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash, user, expires);
        if (adminUntil !== null) db.prepare('INSERT INTO admin_sessions VALUES (?, ?)').run(hash, adminUntil);
      });
    },
    session(raw) {
      if (!raw) return null;
      return db.prepare(`SELECT users.id, users.name, users.email, users.google_sub AS googleSub, admin_sessions.expires_at AS adminUntil
        FROM sessions JOIN users ON users.id = sessions.user_id
        LEFT JOIN admin_sessions ON admin_sessions.token_hash = sessions.token_hash
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).get(digest(raw), Date.now()) ?? null;
    },
    deleteSession(raw) {
      if (raw) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(raw));
    },
    saveChallenge(state, nonce, verifier, expires, admin = false) {
      transaction(() => {
        db.prepare('DELETE FROM oauth_requests WHERE expires_at <= ?').run(Date.now());
        const hash = digest(state);
        db.prepare('INSERT INTO oauth_requests VALUES (?, ?, ?, ?)').run(hash, nonce, verifier, expires);
        if (admin) db.prepare('INSERT INTO admin_oauth_requests VALUES (?)').run(hash);
      });
    },
    consumeChallenge(state) {
      return transaction(() => {
        const hash = digest(state);
        const admin = Boolean(db.prepare('SELECT 1 FROM admin_oauth_requests WHERE state_hash = ?').get(hash));
        const request = db.prepare('DELETE FROM oauth_requests WHERE state_hash = ? AND expires_at > ? RETURNING nonce, verifier')
          .get(hash, Date.now());
        return request ? { ...request, admin } : null;
      });
    },
    adminSummary(adminGoogleSubject) {
      return db.prepare(`SELECT
        (SELECT count(*) FROM users) AS accounts,
        (SELECT count(*) FROM users WHERE google_sub <> ?) AS leads,
        (SELECT count(*) FROM users WHERE created_at >= ?) AS recentAccounts,
        (SELECT count(*) FROM decks) AS decks,
        (SELECT total(quantity) FROM cards WHERE quantity > 0) AS copies`).get(adminGoogleSubject, Date.now() - 30 * 86_400_000);
    },
    adminAccounts(search, excludeSubject, limit, offset) {
      const filter = 'WHERE (? IS NULL OR google_sub <> ?) AND (instr(lower(email), ?) > 0 OR instr(lower(name), ?) > 0)';
      const needle = search.toLowerCase();
      const params = [excludeSubject, excludeSubject, needle, needle];
      const { total } = db.prepare(`SELECT count(*) AS total FROM users ${filter}`).get(...params);
      const accounts = db.prepare(`SELECT name, email, created_at AS createdAt, last_login_at AS lastLoginAt,
        EXISTS(SELECT 1 FROM movements WHERE owner_id = users.id)
          OR EXISTS(SELECT 1 FROM decks WHERE owner_id = users.id)
          OR EXISTS(SELECT 1 FROM cards WHERE owner_id = users.id AND quantity > 0) AS activated
        FROM users ${filter}
        ORDER BY created_at DESC, last_login_at DESC, id LIMIT ? OFFSET ?`).all(...params, limit, offset);
      return { accounts, total };
    },
  };
}
