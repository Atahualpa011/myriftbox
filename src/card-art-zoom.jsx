import React, { useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { CardArt } from './ui.jsx';

const fitted = { scale: 1, x: 0, y: 0 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = event => ({ x: event.clientX, y: event.clientY });

export function CardArtZoom({ card }) {
  const pointers = useRef(new Map());
  const current = useRef(fitted);
  const [view, setView] = useState(fitted);
  const enlarged = view.scale > 1;
  const ZoomIcon = enlarged ? ZoomOut : ZoomIn;

  function update(scale, x, y) {
    // Offsets are fractions of the viewport, so rotating the phone keeps the card in bounds.
    const limit = (scale - 1) / 2;
    const next = { scale, x: clamp(x, -limit, limit), y: clamp(y, -limit, limit) };
    current.current = next;
    setView(next);
  }

  function start(event) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    pointers.current.set(event.pointerId, point(event));
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = point(event);
    pointers.current.set(event.pointerId, next);
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    const { scale, x, y } = current.current;

    if (pointers.current.size === 1) {
      if (scale > 1) update(scale, x + (next.x - previous.x) / width, y + (next.y - previous.y) / height);
      return;
    }

    const other = [...pointers.current].find(([id]) => id !== event.pointerId)[1];
    const nextScale = clamp(scale * distance(next, other) / Math.max(1, distance(previous, other)), 1, 4);
    const ratio = nextScale / scale;
    // Keep the part of the card underneath the pinch midpoint there as the fingers move.
    const anchorX = ((previous.x + other.x) / 2 - left) / width - .5;
    const anchorY = ((previous.y + other.y) / 2 - top) / height - .5;
    update(nextScale,
      x * ratio + anchorX * (1 - ratio) + (next.x - previous.x) / (2 * width),
      y * ratio + anchorY * (1 - ratio) + (next.y - previous.y) / (2 * height));
  }

  function end(event) {
    pointers.current.delete(event.pointerId);
  }

  function panWithKey(event) {
    const offsets = { ArrowLeft: [.15, 0], ArrowRight: [-.15, 0], ArrowUp: [0, .15], ArrowDown: [0, -.15] };
    const offset = offsets[event.key];
    if (!enlarged || !offset) return;
    event.preventDefault();
    const { scale, x, y } = current.current;
    update(scale, x + offset[0], y + offset[1]);
  }

  const art = <CardArt id={card.imageId} setCode={card.setCode} full eager alt={`Carta de ${card.name}`} />;
  return <figure className={card.landscape ? 'preview-art landscape' : 'preview-art'}>
    {card.imageId ? <div className="preview-art-window" data-enlarged={enlarged}>
      <div className="preview-art-gesture" onPointerDown={start} onPointerMove={move}
        onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
        <div className="preview-art-image" style={{ transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.scale})` }}>
          {art}
        </div>
      </div>
      <button type="button" className="icon-button preview-art-zoom"
        aria-label={enlarged ? 'Restablecer tamaño de la imagen' : 'Ampliar imagen'}
        onClick={() => update(enlarged ? 1 : 2.5, 0, 0)} onKeyDown={panWithKey}>
        <ZoomIcon size={17} aria-hidden="true" />
      </button>
    </div> : art}
  </figure>;
}
