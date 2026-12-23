import { defaultPreferences } from '../shared/account.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const token = () => randomBytes(32).toString('base64url');
const challenge = verifier => createHash('sha256').update(verifier).digest('base64url');
const oneWeek = 7 * 24 * 60 * 60 * 1000;
const tenMinutes = 10 * 60 * 1000;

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
  const { origin, googleClientId, googleSecret, allowedEmails, allowAnyGoogleAccount } = config;
  const enabled = Boolean(googleClientId && googleSecret && (allowAnyGoogleAccount || allowedEmails?.size));
  const canSignIn = email => Boolean(email && (allowAnyGoogleAccount || allowedEmails?.has(email)));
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
    return user && canSignIn(user.email) ? { id: user.id, name: user.name } : null;
  }

  app.get('/api/session', (req, res) => {
    const user = sessionUser(req);
    res.json({ user, googleEnabled: enabled, ...(user ? { preferences: store.preferences(user.id) ?? defaultPreferences } : {}) });
  });

  app.get('/api/auth/google', (_req, res) => {
    if (!enabled) return res.redirect('/?login=config');
    const state = token();
    const nonce = token();
    const verifier = token();
    store.saveChallenge(state, nonce, verifier, Date.now() + tenMinutes);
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
    if (error || typeof code !== 'string' || !code) return res.redirect('/?login=cancelled');
    try {
      const identity = await exchange(code, attempt.verifier);
      if (!identity?.sub || identity.nonce !== attempt.nonce) return res.redirect('/?login=invalid');
      const email = typeof identity.email === 'string' ? identity.email.trim().toLowerCase() : '';
      if (identity.email_verified !== true || !canSignIn(email)) return res.redirect('/?login=restricted');
      const name = (typeof identity.name === 'string' ? identity.name.trim().slice(0, 80) : '') || 'Coleccionista';
      const user = store.userFromGoogle({ sub: identity.sub, email, name });
      const session = token();
      store.deleteSession(readCookie(req, sessionCookie));
      store.createSession(user.id, session, Date.now() + oneWeek);
      res.cookie(sessionCookie, session, { ...options, maxAge: oneWeek });
      return res.redirect('/');
    } catch {
      return res.redirect('/?login=invalid');
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    store.deleteSession(readCookie(req, sessionCookie));
    res.clearCookie(sessionCookie, options);
    res.status(204).end();
  });

  return (req, res, next) => {
    req.user = sessionUser(req);
    if (!req.user) return res.status(401).json({ error: 'Volvé a ingresar para abrir tu colección.' });
    next();
  };
}
