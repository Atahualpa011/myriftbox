import { defaultPreferences } from '../shared/account.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const token = () => randomBytes(32).toString('base64url');
const challenge = verifier => createHash('sha256').update(verifier).digest('base64url');
const oneWeek = 7 * 24 * 60 * 60 * 1000;
const tenMinutes = 10 * 60 * 1000;
const adminDuration = 30 * 60 * 1000;
const adminLogin = '/api/auth/google?intent=admin';

function readCookie(req, name) {
  return req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function matchState(first, second) {
  if (typeof first !== 'string' || typeof second !== 'string') return false;
  if (!/^[\w-]{43}$/.test(first) || !/^[\w-]{43}$/.test(second)) return false;
  return timingSafeEqual(Buffer.from(first), Buffer.from(second));
}

export function installAuth(app, store, config, exchangeForTest) {
  const { origin, googleClientId, googleSecret, allowedEmails, allowAnyGoogleAccount, adminEmail, adminGoogleSubject } = config;
  const enabled = Boolean(googleClientId && googleSecret && (allowAnyGoogleAccount || allowedEmails?.size));
  const adminEnabled = enabled && Boolean(adminEmail && adminGoogleSubject);
  const canSignIn = email => Boolean(email && (allowAnyGoogleAccount || allowedEmails?.has(email)));
  const isAdmin = (email, subject) => adminEnabled && email === adminEmail && subject === adminGoogleSubject;
  const redirectUri = `${origin}/api/auth/google/callback`;
  const secure = origin.startsWith('https://');
  const sessionCookie = secure ? '__Host-myriftbox_session' : 'myriftbox_session';
  const stateCookie = secure ? '__Host-myriftbox_oauth' : 'myriftbox_oauth';
  const options = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  const google = enabled ? new OAuth2Client(googleClientId, googleSecret, redirectUri) : null;

  async function exchange(code, verifier) {
    if (exchangeForTest) return exchangeForTest(code, verifier);
    const { tokens } = await google.getToken({ code, codeVerifier: verifier, redirect_uri: redirectUri });
    if (!tokens.id_token) return null;
    const verified = await google.verifyIdToken({ idToken: tokens.id_token, audience: googleClientId });
    return verified.getPayload();
  }

  function sessionUser(req) {
    if (!enabled) return null;
    const user = store.session(readCookie(req, sessionCookie));
    return user && canSignIn(user.email) ? user : null;
  }

  const publicUser = user => user ? { id: user.id, name: user.name } : null;

  app.get('/api/session', (req, res) => {
    const user = publicUser(sessionUser(req));
    res.json({ user, googleEnabled: enabled, ...(user ? { preferences: store.preferences(user.id) ?? defaultPreferences } : {}) });
  });

  app.get('/api/auth/google', (req, res) => {
    const admin = req.query.intent === 'admin';
    if (admin && !adminEnabled) return res.sendStatus(404);
    if (!enabled) return res.redirect('/?login=config');
    const state = token();
    const nonce = token();
    const verifier = token();
    store.saveChallenge(state, nonce, verifier, Date.now() + tenMinutes, admin);
    res.cookie(stateCookie, state, { ...options, maxAge: tenMinutes });
    const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorization.search = new URLSearchParams({
      client_id: googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state,
      nonce,
      code_challenge: challenge(verifier),
      code_challenge_method: 'S256',
    });
    return res.redirect(authorization.toString());
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const { state, code, error } = req.query;
    const browserState = readCookie(req, stateCookie);
    if (!enabled) return res.redirect('/?login=config');
    if (!matchState(state, browserState)) return res.redirect('/?login=expired');
    res.clearCookie(stateCookie, options);
    const attempt = store.consumeChallenge(state);
    if (!attempt) return res.redirect('/?login=expired');
    const reject = reason => res.redirect(attempt.admin ? '/admin?access=retry' : '/?login=' + reason);
    if (error || typeof code !== 'string' || !code) return reject('cancelled');
    try {
      const identity = await exchange(code, attempt.verifier);
      if (typeof identity?.sub !== 'string' || !identity.sub || identity.nonce !== attempt.nonce) return reject('invalid');
      const email = typeof identity.email === 'string' ? identity.email.trim().toLowerCase() : '';
      if (identity.email_verified !== true || !canSignIn(email) || (attempt.admin && !isAdmin(email, identity.sub))) {
        return reject('restricted');
      }
      const name = (typeof identity.name === 'string' ? identity.name.trim().slice(0, 80) : '') || 'Coleccionista';
      const user = store.userFromGoogle({ sub: identity.sub, email, name });
      const session = token();
      store.createSession(user.id, session, Date.now() + oneWeek, {
        previous: readCookie(req, sessionCookie),
        adminUntil: attempt.admin ? Date.now() + adminDuration : null,
      });
      res.cookie(sessionCookie, session, { ...options, maxAge: oneWeek });
      if (attempt.admin) console.info('MyRiftBox administrator signed in.');
      return res.redirect(attempt.admin ? '/admin' : '/');
    } catch {
      return reject('invalid');
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    store.deleteSession(readCookie(req, sessionCookie));
    res.clearCookie(sessionCookie, options);
    res.status(204).end();
  });

  function requireUser(req, res, next) {
    req.user = publicUser(sessionUser(req));
    if (!req.user) return res.status(401).json({ error: 'Volvé a ingresar para abrir tu colección.' });
    next();
  }

  function adminGate(req, res, next) {
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    if (!config.dev) res.set('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (!adminEnabled) return res.sendStatus(404);
    const user = sessionUser(req);
    if (user && isAdmin(user.email, user.googleSub) && user.adminUntil > Date.now()) {
      res.locals.adminUntil = user.adminUntil;
      return next();
    }

    const wrongAccount = user && !isAdmin(user.email, user.googleSub);
    if (req.baseUrl.toLowerCase() === '/api/admin') {
      return res.status(wrongAccount ? 403 : 401).json({
        error: wrongAccount ? 'Esa cuenta no tiene acceso al panel.' : 'Confirmá tu cuenta con Google para abrir el panel.',
      });
    }
    if (!wrongAccount && req.query.access !== 'retry') return res.redirect(303, adminLogin);
    return res.status(403).type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>Acceso al panel · MyRiftBox</title>
      <main><h1>Acceso al panel</h1><p>Ingresá con la cuenta de Google autorizada para administrar MyRiftBox.</p>
      <a href="${adminLogin}">Continuar con Google</a> · <a href="/">Volver a MyRiftBox</a></main></html>`);
  }

  return { requireUser, adminGate };
}
