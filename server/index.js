import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import express from 'express';
import { createApp } from './app.js';
import { readVisualIndex } from './visual-index.js';
import { createRiftHunt } from './rifthunt.js';
import { createHiMarket } from './himarket.js';
import { createScanNames } from './scan-names.js';
import { openStore } from './store.js';

if (existsSync('.env')) loadEnvFile();
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const origin = new URL(process.env.APP_ORIGIN || `http://localhost:${port}`);
if (!['http:', 'https:'].includes(origin.protocol) || origin.href !== `${origin.origin}/`) {
  throw new Error('APP_ORIGIN debe ser un origen HTTP o HTTPS sin ruta.');
}
if (origin.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
  throw new Error('APP_ORIGIN requiere HTTPS fuera de localhost.');
}
const allowedEmails = new Set([process.env.GOOGLE_ALLOWED_EMAIL, process.env.GOOGLE_ALLOWED_EMAILS]
  .join(',').split(',').map(email => email.trim().toLowerCase()).filter(Boolean));
if ([...allowedEmails].some(email => !/^[^\s@]+@[^\s@]+$/.test(email))) {
  throw new Error('Revisá los correos de la lista de acceso de Google.');
}
const allowAnyGoogleAccount = process.env.GOOGLE_ALLOW_ANY_VERIFIED_ACCOUNT === 'true';
const audienceConfigured = allowAnyGoogleAccount || allowedEmails.size > 0;
const config = {
  origin: origin.origin,
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim(),
  googleSecret: process.env.GOOGLE_CLIENT_SECRET?.trim(),
  allowedEmails,
  allowAnyGoogleAccount,
  adminEmail: process.env.ADMIN_GOOGLE_EMAIL?.trim().toLowerCase(),
  adminGoogleSubject: process.env.ADMIN_GOOGLE_SUB?.trim(),
  justTcgKey: process.env.JUSTTCG_API_KEY?.trim(),
  dev,
};
const access = [config.googleClientId, config.googleSecret, audienceConfigured];
if (access.some(Boolean) && !access.every(Boolean)) {
  throw new Error('Configurá GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y el acceso de Google.');
}
if ((config.adminEmail || config.adminGoogleSubject)
    && (!/^[^\s@,]+@[^\s@,]+$/.test(config.adminEmail ?? '') || !/^[\x21-\x7e]{1,255}$/.test(config.adminGoogleSubject ?? ''))) {
  throw new Error('Configurá ADMIN_GOOGLE_EMAIL y ADMIN_GOOGLE_SUB para abrir el panel.');
}
const databasePath = process.env.DATABASE_PATH || './data/myriftbox.sqlite';
const store = openStore(databasePath);
const riftHunt = audienceConfigured && process.env.RIFTHUNT_ENABLED !== 'false' ? createRiftHunt({ store }) : null;
const scanNames = audienceConfigured && process.env.OPENRIFT_NAMES_ENABLED !== 'false' ? createScanNames({ store }) : null;
const hiMarket = audienceConfigured && process.env.HIMARKET_ENABLED !== 'false' ? createHiMarket({ store }) : null;
const visualIndex = readVisualIndex(process.env.VISUAL_INDEX_PATH || resolve(dirname(databasePath), 'visual-index.json'));
const artPath = resolve(process.env.ART_PATH || resolve(dirname(databasePath), 'art'));
const app = createApp({ config, store, riftHunt, scanNames, hiMarket, visualIndex, artPath });
const server = createServer(app);
if (dev) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    appType: 'spa',
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,pfx,p12}', '**/.git/**', '**/data/**', '**/*.sqlite*'] },
    },
  });
  app.use(vite.middlewares);
} else {
  const dist = resolve('dist');
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Ejecutá pnpm build antes de iniciar la aplicación.');
  app.use(express.static(dist, {
    index: false,
    setHeaders(res, file) {
      if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get(['/', '/admin'], (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}
server.listen(port, host, () => {
  riftHunt?.start();
  scanNames?.start();
  hiMarket?.start();
  console.log(`MyRiftBox está listo en ${origin.origin}`);
});
