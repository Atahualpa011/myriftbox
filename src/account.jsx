import React, { useState } from 'react';
import { ChevronRight, LogOut, Map, Settings, Tag, UserRound } from 'lucide-react';
import { cardLanguages, cardLanguageOptions, collectionOrders, visibleCardLanguage } from '../shared/account.js';
import { api } from './api.js';
import { Failure, Modal } from './ui.jsx';

export function More({ user, preferences, logout, onAccount, onExpired }) {
  const [failure, setFailure] = useState('');
  const [editor, setEditor] = useState('');
  const [notice, setNotice] = useState('');
  const isProfile = editor === 'profile';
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
  function open(next) {
    setFailure('');
    setNotice('');
    setEditor(next);
  }
  async function save(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setFailure('');
    try {
      const change = await api(isProfile ? '/profile' : '/preferences', { method: isProfile ? 'PATCH' : 'PUT', body: fields });
      onAccount(change);
      setEditor('');
      setNotice(isProfile ? 'Perfil guardado.' : 'Configuración guardada.');
    } catch (error) {
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-title page-title-centered"><h1>Más</h1></div>
      <div className="more-list">
        <button type="button" className="menu-row menu-action" onClick={() => open('profile')}><UserRound size={20} aria-hidden="true" />
          <span><strong>Perfil</strong><small>{user.name}</small></span><ChevronRight size={17} aria-hidden="true" />
        </button>
        <button type="button" className="menu-row menu-action" onClick={() => open('preferences')}><Settings size={20} aria-hidden="true" />
          <span><strong>Configuración</strong><small>{cardLanguages[preferences.cardLanguage]} · {collectionOrders[preferences.collectionOrder]}</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
        <div className="menu-row"><Map size={20} aria-hidden="true" /><div><h2>Mapa</h2><p>Actividad en tu zona</p></div><span className="badge">Próximamente</span></div>
        <div className="menu-row"><Tag size={20} aria-hidden="true" /><div><h2>Ofertas cerca</h2><p>Cartas a la venta en tu zona</p></div><span className="badge">Próximamente</span></div>
        <button className="button secondary sign-out" disabled={busy} onClick={signOut}><LogOut size={18} aria-hidden="true" /> {busy ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
        <p className="art-credit">MyRiftBox se creó bajo la política Legal Jibber Jabber de Riot Games y usa recursos de su propiedad. Riot Games no respalda ni patrocina este proyecto.</p>
        {!editor && failure && <Failure>{failure}</Failure>}
        {notice && <p className="confirmation" role="status">{notice}</p>}
      </div>
      {editor && <Modal title={isProfile ? 'Perfil' : 'Configuración'} onClose={() => open('')} busy={busy}>
        <form className="form-stack" onSubmit={save}>
          {isProfile ? <label>Nombre visible<input name="name" defaultValue={user.name} maxLength={60} required autoFocus /></label> : <>
            <label>Idioma de carta predeterminado<select name="cardLanguage" defaultValue={visibleCardLanguage(preferences.cardLanguage)}>
              {cardLanguageOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Orden inicial de Colección<select name="collectionOrder" defaultValue={preferences.collectionOrder}>
              {Object.entries(collectionOrders).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </>}
          {failure && <Failure>{failure}</Failure>}
          <div className="form-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={() => open('')}>Cancelar</button>
            <button className="button primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
          </div>
        </form>
      </Modal>}
    </>
  );
}
