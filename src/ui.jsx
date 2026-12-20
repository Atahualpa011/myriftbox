import React, { useEffect, useRef, useState } from 'react';
import { BookCopy, Boxes, House, MoreHorizontal, ScanLine, X } from 'lucide-react';
import { setColors } from './api.js';

export function Brand() {
  return (
    <a className="brand" href="#inicio" aria-label="MyRiftBox, Inicio">
      <span className="brand-mark" aria-hidden="true"><i /></span>
      <span>MyRiftBox</span>
    </a>
  );
}

export const tabs = [
  { id: 'inicio', label: 'Inicio', icon: House },
  { id: 'coleccion', label: 'Colección', icon: Boxes },
  { id: 'escaner', label: 'Escáner', icon: ScanLine },
  { id: 'mazos', label: 'Mazos', icon: BookCopy },
  { id: 'mas', label: 'Más', icon: MoreHorizontal },
];

export function Navigation({ page }) {
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      <div>
        {tabs.map(({ id, label, icon: Icon }) => (
          <a key={id} className={id === 'escaner' ? 'scan-tab' : undefined} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
            <span className="tab-icon"><Icon size={19} aria-hidden="true" /></span>
            <span>{label}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

export function Modal({ title, children, onClose, busy = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="dialog" aria-label={title} onCancel={event => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <header className="dialog-header">
        <h2>{title}</h2>
        <button className="icon-button" type="button" aria-label="Cerrar" disabled={busy} onClick={onClose}><X size={19} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function Failure({ children }) {
  return <p className="failure" role="alert">{children}</p>;
}

export function CardGlyph({ color = 'gold' }) {
  return <span className={`card-glyph tone-${color}`} aria-hidden="true"><i /></span>;
}

function Artwork({ src, color, kind, eager }) {
  const [failed, setFailed] = useState(false);
  return <span className={'artwork artwork-' + kind} aria-hidden="true">
    {src && !failed ? <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(true)} />
      : <CardGlyph color={color} />}
  </span>;
}

export function CardArt({ id, setCode, eager = false }) {
  const src = /^[a-f0-9-]{36}$/.test(id ?? '') ? '/art/cards/' + id + '.webp' : '';
  return <Artwork key={src} src={src} color={setColors[setCode]} kind="card" eager={eager} />;
}

export function SetArt({ setCode }) {
  const src = '/art/sets/' + setCode + '.webp';
  return <Artwork key={src} src={src} color={setColors[setCode]} kind="set" />;
}
