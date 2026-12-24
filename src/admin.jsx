import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Layers3, LogOut, Search, UserPlus, UsersRound } from 'lucide-react';
import { api, number } from './api.js';
import { Brand, Failure } from './ui.jsx';
import './admin.css';

const adminLogin = '/api/auth/google?intent=admin';
const time = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' });
const stats = [
  ['accounts', 'Cuentas creadas', UsersRound],
  ['leads', 'Leads', UserPlus],
  ['recentAccounts', 'Altas en 30 días', UserPlus],
  ['decks', 'Mazos guardados', BookOpen],
  ['copies', 'Copias en colecciones', Layers3],
];

function AccountDate({ value }) {
  return value == null ? 'Sin registro' : <time dateTime={new Date(value).toISOString()}>{time.format(value)}</time>;
}

export default function Admin() {
  const [view, setView] = useState('accounts');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(null);
  const [locked, setLocked] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const restore = event => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  useEffect(() => {
    if (locked || signingOut) return;
    const controller = new AbortController();
    api('/admin/query', { method: 'POST', body: { view, q: query, page }, signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setResult(data);
      setExpiresAt(data.accessExpiresAt);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].includes(error.status)) setLocked(true);
      else setFailure(error.message);
    });
    return () => controller.abort();
  }, [view, query, page, attempt, locked, signingOut]);

  useEffect(() => {
    if (!expiresAt) return;
    function lockIfExpired() {
      if (Date.now() < expiresAt) return;
      setResult(null);
      setLocked(true);
    }
    const timer = window.setTimeout(lockIfExpired, Math.max(0, expiresAt - Date.now()));
    window.addEventListener('focus', lockIfExpired);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', lockIfExpired);
    };
  }, [expiresAt]);

  function refresh() {
    setResult(null);
    setFailure(null);
    setAttempt(current => current + 1);
  }

  async function logout() {
    setResult(null);
    setSigningOut(true);
    try {
      await api('/auth/logout', { method: 'POST' });
      window.location.replace('/');
    } catch (error) {
      setFailure(error.message);
      setSigningOut(false);
    }
  }

  return <main className="admin-page">
    <header className="admin-header">
      <Brand />
      <div className="admin-actions">
        <a href="/" className="button secondary compact"><ArrowLeft size={16} aria-hidden="true" /> Ir a la app</a>
        <button type="button" className="button secondary compact" onClick={logout} disabled={signingOut}>
          <LogOut size={16} aria-hidden="true" /> Cerrar sesión
        </button>
      </div>
    </header>
    <div className="page-title"><h1>Administración</h1></div>
    {locked ? <section className="admin-panel">
      <Failure>El panel requiere una confirmación vigente de tu cuenta.</Failure>
      <a className="button primary compact" href={adminLogin}>Confirmar con Google</a>
    </section> : <>
      {result && <dl className="admin-stats">
        {stats.map(([key, label, Icon]) => <div key={key}>
          <Icon size={18} aria-hidden="true" /><dt>{label}</dt><dd>{number.format(result.summary[key])}</dd>
        </div>)}
      </dl>}
      <section className="admin-panel" aria-label={view === 'leads' ? 'Leads' : 'Cuentas'}>
        <div className="admin-toolbar">
          <div className="admin-actions" role="group" aria-label="Vista del panel">
            {['accounts', 'leads'].map(tab => <button key={tab} type="button"
              className={view === tab ? 'button primary compact' : 'button secondary compact'} aria-pressed={view === tab}
              onClick={() => {
                if (tab === view) return;
                setView(tab);
                setPage(1);
                refresh();
              }}>{tab === 'leads' ? 'Leads' : 'Cuentas'}</button>)}
          </div>
          <form className="admin-search" onSubmit={event => {
            event.preventDefault();
            setQuery(input.trim());
            setPage(1);
            refresh();
          }}>
            <label className="sr-only" htmlFor="admin-search">Nombre o correo</label>
            <input id="admin-search" type="search" placeholder="Nombre o correo" maxLength={100} value={input}
              autoComplete="off" onChange={event => setInput(event.target.value)} />
            <button className="button secondary compact"><Search size={16} aria-hidden="true" /> Buscar</button>
          </form>
        </div>
        {view === 'leads' && <p className="hint">Cada cuenta se registra como lead al completar su primer ingreso con Google.</p>}
        {failure && <Failure>{failure}</Failure>}
        {!result && !failure && <p role="status">{signingOut ? 'Cerrando sesión…' : 'Cargando el panel…'}</p>}
        {result && (result.accounts.length > 0 ? <div className="admin-table">
          <table>
            <thead><tr><th scope="col">Cuenta</th><th scope="col">Alta</th><th scope="col">Último ingreso</th><th scope="col">Uso</th></tr></thead>
            <tbody>{result.accounts.map((account, index) => <tr key={`${account.email}-${index}`}>
              <th scope="row"><strong>{account.name}</strong><span>{account.email}</span></th>
              <td><AccountDate value={account.createdAt} /></td>
              <td><AccountDate value={account.lastLoginAt} /></td>
              <td><span className={account.activated ? 'admin-active' : 'hint'}>{account.activated ? 'Ya usó la app' : 'Registrada'}</span></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="hint">{query ? 'No hay resultados para esa búsqueda.' : view === 'leads' ? 'Todavía no hay leads.' : 'Todavía no hay cuentas.'}</p>)}
        {result && result.total > result.pageSize && <nav className="admin-pagination" aria-label="Páginas">
          <button className="button secondary compact" type="button" aria-label="Página anterior" disabled={page === 1}
            onClick={() => { setPage(page - 1); refresh(); }}><ChevronLeft size={17} aria-hidden="true" /></button>
          <span>Página {page} de {Math.ceil(result.total / result.pageSize)}</span>
          <button className="button secondary compact" type="button" aria-label="Página siguiente" disabled={page * result.pageSize >= result.total}
            onClick={() => { setPage(page + 1); refresh(); }}><ChevronRight size={17} aria-hidden="true" /></button>
        </nav>}
      </section>
    </>}
  </main>;
}
