import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookCopy, LogOut, Map, Settings, Tag, UserRound } from 'lucide-react';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/google-sans/latin-500.css';
import './styles.css';
import './scanner.css';
import { api, number, usd } from './api.js';
import { Collection } from './collection.jsx';
import { Scanner } from './scanner.jsx';
import { loadVisualIndex } from './scan-visual.js';
import { Brand, CardGlyph, Failure, Navigation, SetArt, tabs } from './ui.jsx';

const loginFeedback = {
  config: 'Falta configurar el ingreso con Google.',
  cancelled: 'Cancelaste el ingreso. Podés volver a intentarlo.',
  expired: 'El intento de ingreso venció. Probá de nuevo.',
  invalid: 'Google no pudo confirmar el ingreso. Probá de nuevo.',
  restricted: 'Esa cuenta de Google no está habilitada para esta colección.',
};
const percentages = new Intl.NumberFormat('es-AR', { style: 'percent', maximumFractionDigits: 1 });

function currentPage() {
  const selected = window.location.hash.slice(1);
  return tabs.find(tab => tab.id === selected)?.id ?? 'inicio';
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
  const pricingLabel = summary.listedMedianCopies > 0
    ? summary.manualPriceCopies > 0 ? 'Listed Median y referencias manuales · USD' : 'Listed Median · USD'
    : 'Referencias manuales en USD';
  return (
    <>
      <div className="page-title"><h1>Inicio</h1></div>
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
        <p>Cartas distintas que tenés de la numeración base de cada set.</p>
      </div>
      <ul className="set-list">
        {summary.sets.map(set => {
          const percent = percentages.format(set.owned / set.total);
          return (
            <li key={set.code} className="set-tile">
              <SetArt setCode={set.code} />
              <div className="set-stats">
                <div><h3>{set.name}</h3><span>{set.owned}/{set.total}</span><strong>{percent}</strong></div>
                <progress value={set.owned} max={set.total} aria-label={`Progreso de ${set.name}`} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Decks() {
  return (
    <>
      <div className="page-title"><h1>Mazos</h1></div>
      <section className="empty-state">
        <BookCopy size={30} aria-hidden="true" />
        <h2>Próximamente</h2>
      </section>
    </>
  );
}

function More({ user, logout }) {
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    setFailure('');
    try {
      await logout();
    } catch (error) {
      setFailure(error.message);
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-title"><h1>Más</h1></div>
      <div className="more-list">
        <div className="menu-row"><UserRound size={20} aria-hidden="true" /><div><h2>Perfil</h2><p>{user.name}</p></div></div>
        <div className="menu-row"><Settings size={20} aria-hidden="true" /><div><h2>Configuración</h2><p>Idioma español · referencias en USD</p></div></div>
        <div className="menu-row"><Map size={20} aria-hidden="true" /><div><h2>Mapa</h2><p>Actividad en tu zona</p></div><span className="badge">Próximamente</span></div>
        <div className="menu-row"><Tag size={20} aria-hidden="true" /><div><h2>Ofertas cerca</h2><p>Cartas a la venta en tu zona</p></div><span className="badge">Próximamente</span></div>
        <button className="button secondary sign-out" disabled={busy} onClick={signOut}><LogOut size={18} aria-hidden="true" /> {busy ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
        <p className="art-credit">MyRiftBox se creó bajo la política Legal Jibber Jabber de Riot Games y usa recursos de su propiedad. Riot Games no respalda ni patrocina este proyecto.</p>
        {failure && <Failure>{failure}</Failure>}
      </div>
    </>
  );
}

function App() {
  const [page, setPage] = useState(currentPage);
  const [session, setSession] = useState(null);
  const [inventory, setInventory] = useState(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    function navigate() {
      setPage(currentPage());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await api('/session', { signal: controller.signal });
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

  function endSession() {
    setInventory(null);
    setSession(previous => ({ ...previous, user: null }));
    setPage('inicio');
    window.history.replaceState(null, '', '/');
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    endSession();
  }

  if (failure) return <main className="status-page"><Brand /><Failure>{failure}</Failure>
    <button className="button primary" onClick={() => { setFailure(''); setAttempt(value => value + 1); }}>Reintentar</button></main>;
  if (!session || (session.user && !inventory)) return <main className="status-page"><Brand /><p role="status">Cargando MyRiftBox…</p></main>;
  if (!session.user) return <Login enabled={session.googleEnabled} />;

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>Ir al contenido</a>
      <header className="shell-header"><Brand /></header>
      <main id="main-content" tabIndex={-1} className="shell-main">
        {page === 'inicio' && <Home summary={inventory.summary} />}
        {page === 'coleccion' && <Collection inventory={inventory} onInventory={setInventory} onExpired={endSession} />}
        {page === 'escaner' && <Scanner sets={inventory.sets ?? inventory.summary.sets} onInventory={setInventory} onExpired={endSession} />}
        {page === 'mazos' && <Decks />}
        {page === 'mas' && <More user={session.user} logout={logout} />}
      </main>
      <Navigation page={page} />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
