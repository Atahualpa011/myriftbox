import React, { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, Layers3 } from 'lucide-react';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/google-sans/latin-500.css';
import './styles.css';
import './scanner.css';
import { api, number, usd } from './api.js';
import { defaultPreferences } from '../shared/account.js';
import { compareSetRelease } from '../shared/collection-order.js';
import { More } from './account.jsx';
import { Collection } from './collection.jsx';
import { Decks } from './decks.jsx';
import { Scanner } from './scanner.jsx';
import { initialCatalogView, SetCatalog } from './set-catalog.jsx';
import { readCardPosition } from './card-position.js';
import { loadVisualIndex } from './scan-visual.js';
import { Brand, CardGlyph, Failure, Navigation, SetArt, UpcomingLegacy, tabs } from './ui.jsx';

const loginFeedback = {
  config: 'Falta configurar el ingreso con Google.',
  cancelled: 'Cancelaste el ingreso. Podés volver a intentarlo.',
  expired: 'El intento de ingreso venció. Probá de nuevo.',
  invalid: 'Google no pudo confirmar el ingreso. Probá de nuevo.',
  restricted: 'Esa cuenta de Google todavía no está habilitada para entrar a MyRiftBox.',
};
const percentages = new Intl.NumberFormat('es-AR', { style: 'percent', maximumFractionDigits: 1 });
const emptyCollectionFilters = { query: '', setCode: '', finish: '', order: null };

function currentRoute() {
  const [selected, set] = window.location.hash.slice(1).split('/');
  const page = tabs.find(tab => tab.id === selected)?.id ?? 'inicio';
  return { page, set: page === 'inicio' ? set : undefined };
}

function Login({ enabled }) {
  const reason = new URLSearchParams(window.location.search).get('login');
  return (
    <main className="login">
      <div className="login-content">
        <Brand />
        <div className="display-cards" aria-hidden="true">
          <div className="display-orbit" />
          <CardGlyph color="red" />
          <CardGlyph color="teal" />
          <CardGlyph />
        </div>
        <h1>Tu colección<br />de Riftbound</h1>
        <p>Organizá tus cartas y seguí el progreso de cada set.</p>
        {reason && loginFeedback[reason] && <Failure>{loginFeedback[reason]}</Failure>}
        {enabled ? <a className="button login-button" href="/api/auth/google"><img src="/icons/google-g.png" width="20" height="20" alt="" /> Continuar con Google</a>
          : <p className="login-disabled" role="status">El acceso con Google se habilita cuando se configura la cuenta.</p>}
      </div>
      <small>Proyecto independiente para Riftbound</small>
    </main>
  );
}

function Home({ summary }) {
  const priceSources = [
    [summary.listedMedianCopies, 'Listed Median'],
    [summary.marketPriceCopies, 'Market Price'],
    [summary.convertedPriceCopies, 'HiMarket convertido a USD'],
    [summary.manualPriceCopies, 'Referencias manuales'],
  ];
  const pricingLabel = priceSources.filter(([copies]) => copies > 0).map(([, label]) => label).join(' · ');
  const recentSets = [...summary.sets].sort((a, b) => compareSetRelease(b.code, a.code));
  return (
    <>
      <div className="page-title page-title-centered"><h1>Inicio</h1></div>
      <section className="valuation" aria-label="Valor estimado de tu colección">
        <div>
          <h2>Valor estimado de tu colección</h2>
          <strong>{summary.estimatedCents === null ? 'Sin precio' : usd.format(summary.estimatedCents / 100)}</strong>
          <p>{summary.estimatedCents === null ? 'Agregá una carta con precio para estimar el total.' : pricingLabel}</p>
        </div>
        <div className="valuation-count">
          <b>{number.format(summary.copies)}</b>
          <span>{summary.copies === 1 ? 'copia en total' : 'copias en total'}{summary.unpricedCopies > 0 && <> · {number.format(summary.unpricedCopies)} sin precio</>}</span>
        </div>
      </section>
      <div className="set-heading">
        <h2>Progreso por set</h2>
        <p>El progreso por set cuenta la numeración base.</p>
      </div>
      <ul className="set-list">
        <li className="set-all">
          <a className="set-tile set-link" href="#inicio/todas">
            <span className="artwork artwork-set set-all-icon" aria-hidden="true"><Layers3 size={27} /></span>
            <div className="set-stats">
              <div><h3>Todas</h3><span>{number.format(summary.all?.owned ?? 0)}{summary.all?.total != null && `/${number.format(summary.all.total)}`}</span>
                {summary.all?.total > 0 && <strong>{percentages.format(summary.all.owned / summary.all.total)}</strong>}
              </div>
              <div className="set-progress">
                {summary.all?.total > 0 && <progress value={summary.all.owned} max={summary.all.total} aria-label="Progreso de todas las impresiones" />}
                <b className="set-value">{usd.format((summary.estimatedCents ?? 0) / 100)}</b>
              </div>
            </div>
          </a>
        </li>
        <UpcomingLegacy />
        {recentSets.map(set => {
          const percent = percentages.format(set.owned / set.total);
          return (
            <li key={set.code}><a className="set-tile set-link" href={`#inicio/${set.code}`}>
              <SetArt setCode={set.code} />
              <div className="set-stats">
                <div><h3>{set.name}</h3><span>{set.owned}/{set.total}</span><strong>{percent}</strong></div>
                <div className="set-progress">
                  <progress value={set.owned} max={set.total} aria-label={`Progreso de ${set.name}`} />
                  <b className="set-value">{usd.format((set.estimatedCents ?? 0) / 100)}</b>
                </div>
              </div>
            </a></li>
          );
        })}
      </ul>
    </>
  );
}

async function restoreRunePreference(session, signal) {
  if (!session.user || session.preferences?.runesOwned != null) return session;
  try {
    const value = localStorage.getItem(`myriftbox:runes-owned:${session.user.id}`);
    if (value === 'true' || value === 'false') {
      const { preferences } = await api('/preferences', {
        method: 'PATCH', body: { runesOwned: value === 'true', initialize: true }, signal,
      });
      return { ...session, preferences };
    }
  } catch {
    // A browser preference can be imported on the next visit.
  }
  return session;
}

function App() {
  const [route, setRoute] = useState(currentRoute);
  const { page } = route;
  const [session, setSession] = useState(null);
  const [inventory, setInventory] = useState(null);
  const [collectionFilters, setCollectionFilters] = useState(emptyCollectionFilters);
  const collectionPosition = useRef(null);
  const [catalogViews, setCatalogViews] = useState({});
  const catalogPositions = useRef(new Map());
  const [scannerOrigin, setScannerOrigin] = useState(null);
  const [readingLanguageSave, setReadingLanguageSave] = useState(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const activeSet = inventory?.summary.sets.find(set => set.code === route.set);
  const catalogKey = page === 'inicio' && (activeSet || route.set === 'todas') ? route.set : null;

  const navigate = useEffectEvent(() => {
    const next = currentRoute();
    if (page === 'coleccion' && next.page !== 'coleccion') {
      collectionPosition.current = readCardPosition();
    }
    if (catalogKey && (next.page !== 'inicio' || next.set !== catalogKey)) {
      catalogPositions.current.set(catalogKey, readCardPosition());
    }
    if (next.page === 'escaner' && page !== 'escaner') {
      setScannerOrigin(catalogKey ? { href: `#inicio/${catalogKey}`, name: activeSet?.name ?? 'Todas' } : null);
    } else if (page === 'escaner' && next.page !== 'escaner') {
      setScannerOrigin(null);
    }
    setRoute(next);
    if (next.page !== 'coleccion') window.scrollTo(0, 0);
  });

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const onHashChange = () => navigate();
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await restoreRunePreference(await api('/session', { signal: controller.signal }), controller.signal);
        if (controller.signal.aborted) return;
        setSession(result);
        if (result.user) {
          void loadVisualIndex();
          const next = await api('/collection', { signal: controller.signal });
          if (!controller.signal.aborted) setInventory(next);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.status === 401) setSession(previous => previous ? { ...previous, user: null } : null);
        else setFailure(error.message);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const endSession = useCallback(() => {
    setInventory(null);
    setCollectionFilters(emptyCollectionFilters);
    collectionPosition.current = null;
    setCatalogViews({});
    catalogPositions.current.clear();
    setScannerOrigin(null);
    setReadingLanguageSave(null);
    setSession(previous => ({ ...previous, user: null }));
    setRoute({ page: 'inicio' });
    window.history.replaceState(null, '', '/');
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    endSession();
  }

  if (failure) return <main className="status-page"><Brand /><Failure>{failure}</Failure>
    <button className="button primary" onClick={() => { setFailure(''); setAttempt(value => value + 1); }}>Reintentar</button></main>;
  if (!session || (session.user && !inventory)) return <main className="status-page"><Brand /><p role="status">Cargando MyRiftBox…</p></main>;
  if (!session.user) return <Login enabled={session.googleEnabled} />;

  const preferences = session.preferences ?? defaultPreferences;

  function updatePreference(key, value) {
    setSession(current => current.user?.id === session.user.id
      ? { ...current, preferences: { ...current.preferences, [key]: value } } : current);
  }

  async function saveReadingLanguage(readingLanguage) {
    if (readingLanguageSave?.language) return;
    setReadingLanguageSave({ language: readingLanguage });
    try {
      const result = await api('/preferences/reading-language', { method: 'PUT', body: { readingLanguage } });
      updatePreference('readingLanguage', result.preferences.readingLanguage);
      setReadingLanguageSave(null);
    } catch (error) {
      if (error.status === 401) endSession();
      else setReadingLanguageSave({ error: error.message });
    }
  }

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>Ir al contenido</a>
      <header className="shell-header"><Brand /></header>
      <main id="main-content" tabIndex={-1} className="shell-main">
        {page === 'inicio' && (catalogKey
          ? <SetCatalog key={catalogKey} set={activeSet} inventory={inventory.cards} onExpired={endSession}
              view={catalogViews[catalogKey] ?? initialCatalogView} position={catalogPositions.current.get(catalogKey)}
              onViewChange={change => setCatalogViews(current => ({
                ...current, [catalogKey]: { ...(current[catalogKey] ?? initialCatalogView), ...change },
              }))} />
          : <Home summary={inventory.summary} />)}
        {page === 'coleccion' && <Collection preferences={preferences} inventory={inventory} onInventory={setInventory} onExpired={endSession}
          position={collectionPosition.current} filters={collectionFilters} onFilters={change => setCollectionFilters(current => ({ ...current, ...change }))}
          onViewSaved={view => updatePreference('collectionView', view)} />}
        {page === 'escaner' && <>
          {scannerOrigin && <a className="button secondary compact catalog-back" href={scannerOrigin.href}>
            <ArrowLeft size={16} aria-hidden="true" /> Volver a {scannerOrigin.name}
          </a>}
          <Scanner preferredLanguage={preferences.cardLanguage} savedReadingLanguage={readingLanguageSave?.language ?? preferences.readingLanguage}
            savingReadingLanguage={Boolean(readingLanguageSave?.language)} readingLanguageError={readingLanguageSave?.error}
            onReadingLanguageChange={saveReadingLanguage} sets={inventory.sets ?? inventory.summary.sets} onInventory={setInventory} onExpired={endSession} />
        </>}
        {page === 'mazos' && <Decks inventory={inventory.cards} onExpired={endSession} runesOwned={preferences.runesOwned ?? false}
          onRunesSaved={runesOwned => updatePreference('runesOwned', runesOwned)} />}
        {page === 'mas' && <More user={session.user} preferences={preferences} logout={logout} onExpired={endSession}
          onAccount={change => setSession(current => ({ ...current, ...change }))} />}
      </main>
      <Navigation page={page} homeHref={scannerOrigin?.href} />
    </div>
  );
}

const isAdminPage = /^\/admin\/?$/i.test(window.location.pathname);
if (navigator.maxTouchPoints > 1 && 'ongesturestart' in window) {
  // Safari can allow pinch zoom even when the viewport sets a scale limit.
  const preventZoom = event => event.preventDefault();
  document.addEventListener('gesturestart', preventZoom, { passive: false });
  document.addEventListener('gesturechange', preventZoom, { passive: false });
}
const Admin = lazy(() => import('./admin.jsx'));
createRoot(document.getElementById('root')).render(isAdminPage
  ? <Suspense fallback={<main className="status-page"><Brand /><p role="status">Cargando el panel…</p></main>}><Admin /></Suspense>
  : <App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
