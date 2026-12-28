import React, { useEffect, useRef, useState } from 'react';
import { BookCopy, Boxes, Check, House, MoreHorizontal, ScanLine, X } from 'lucide-react';
import { cardArtPath, finishLabel, setColors } from './api.js';

export function Brand() {
  return (
    <a className="brand" href="#inicio" aria-label="MyRiftBox, Inicio">
      <img className="brand-mark" src="/icons/myriftbox-transparent-192.png" width="35" height="35" alt="" />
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

export function Navigation({ page, homeHref = '#inicio' }) {
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      <div>
        {tabs.map(({ id, label, icon: Icon }) => (
          <a key={id} className={id === 'escaner' ? 'scan-tab' : undefined} href={id === 'inicio' ? homeHref : `#${id}`}
            aria-current={page === id ? 'page' : undefined}>
            <span className="tab-icon"><Icon size={19} aria-hidden="true" /></span>
            <span>{label}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

export function Modal({ title, children, onClose, busy = false, className = '' }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className={`dialog ${className}`} aria-label={title} onCancel={event => {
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

export function FinishField({ finishes = [], value, onChange, disabled = false }) {
  if (finishes.length === 1) {
    return <label>Acabado<input value={finishLabel[finishes[0]]} readOnly /></label>;
  }
  const options = finishes.length ? finishes : Object.keys(finishLabel);
  return <label>Acabado<select value={value} required disabled={disabled} onChange={event => onChange(event.target.value)}>
    <option value="">Elegí el acabado</option>
    {options.map(finish => <option value={finish} key={finish}>{finishLabel[finish]}</option>)}
  </select></label>;
}

export function CardGlyph({ color = 'gold' }) {
  return <span className={`card-glyph tone-${color}`} aria-hidden="true"><i /></span>;
}

function Artwork({ sources, denseSrc, color, kind, eager, alt = '', skeleton = false }) {
  const [failures, setFailures] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const visibleSrc = sources[failures];
  const srcSet = !failures && denseSrc ? `${visibleSrc} 1x, ${denseSrc} 2x` : undefined;
  return <span className={'artwork artwork-' + kind} aria-hidden={alt ? undefined : true}>
    {visibleSrc ? <>
      {skeleton && !loaded && <span className="art-skeleton" aria-hidden="true" />}
      <img src={visibleSrc} srcSet={srcSet} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async"
        className={skeleton && !loaded ? 'art-pending' : undefined} onLoad={() => setLoaded(true)} onError={() => {
          setLoaded(false);
          setFailures(count => count + 1);
        }} />
    </>
      : <CardGlyph color={color} />}
  </span>;
}

export function CardArt({ id, setCode, eager = false, detailed = false, full = false, sharp = false, alt }) {
  const thumbnail = cardArtPath(id);
  const detail = cardArtPath(id, 'details');
  const sources = full ? [cardArtPath(id, 'full'), detail, thumbnail] : detailed ? [detail, thumbnail] : sharp ? [thumbnail, thumbnail] : [thumbnail];
  return <Artwork key={sources[0]} sources={sources} denseSrc={sharp ? detail : undefined}
    color={setColors[setCode]} kind="card" eager={eager} alt={alt} skeleton={full} />;
}

export function CardGridTile({ card, picked, onClick, children, attribution }) {
  return <li className={`catalog-card ${card.quantity > 0 ? 'catalog-owned' : 'catalog-missing'}${picked ? ' catalog-picked' : ''}`}
    data-card-position={card.id}>
    <button className="catalog-card-open" type="button" aria-haspopup={picked === undefined ? 'dialog' : undefined}
      aria-pressed={picked} onClick={onClick}>
      <CardArt id={card.imageId} setCode={card.setCode} sharp />
      {picked !== undefined && <span className="catalog-pick" aria-hidden="true">{picked && <Check size={15} />}</span>}
      <div className="catalog-card-info">
        <h2>{card.name}</h2>
        {children}
      </div>
    </button>
    {attribution}
  </li>;
}

export function SetArt({ setCode }) {
  const src = '/art/sets/' + setCode + '.webp?v=2';
  return <Artwork key={src} sources={[src]} color={setColors[setCode]} kind="set" />;
}

export function UpcomingLegacy() {
  return <li className="set-tile upcoming-set">
    <SetArt setCode="LGC" />
    <h3>Legacy</h3>
    <span className="badge">Próximamente</span>
  </li>;
}
