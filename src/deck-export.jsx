import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Printer } from 'lucide-react';
import { number } from './api.js';
import { exportJpgArchive, exportJpgs, exportPlan, gridRows, proxyCopyLimit, proxyPageSize } from './deck-export.js';
import { Failure, Modal } from './ui.jsx';

const options = [
  { value: 'deck', title: 'Mazo completo en PDF', description: 'Todas las secciones y copias del mazo.', icon: FileText },
  { value: 'missing', title: 'Faltantes en PDF', description: 'Solo las copias que te faltan para completar el mazo.', icon: Printer },
  { value: 'jpg', title: 'Faltantes en JPG', description: 'Hasta nueve cartas distintas por imagen, con cantidades para compartir.', icon: ImageIcon },
];

function startDownload({ url, name }) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

function GridPreview({ count }) {
  return <div className="export-grid" aria-hidden="true">
    {gridRows(Math.min(count, proxyPageSize)).map((columns, index) => <div key={index}>
      {Array.from({ length: columns }, (_, cell) => <span key={cell} />)}
    </div>)}
  </div>;
}

export function DeckExport({ deck, onClose }) {
  const [option, setOption] = useState('deck');
  const [layout, setLayout] = useState('list');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [downloads, setDownloads] = useState([]);
  const urls = useRef([]);
  const active = useRef(true);
  const plan = exportPlan(deck, option, layout);
  const jpg = option === 'jpg';
  const proxy = !jpg && layout === 'proxy';
  const tooLarge = proxy && plan.copies > proxyCopyLimit;

  function clearUrls() {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearUrls();
    };
  }, []);

  function change(set, value) {
    set(value);
    setFailure('');
    clearUrls();
    setDownloads([]);
  }

  async function generate(event) {
    event.preventDefault();
    if (busy || tooLarge || !plan.pages) return;
    setBusy(true);
    setFailure('');
    clearUrls();
    setDownloads([]);
    try {
      let files;
      if (jpg) {
        files = await exportJpgs(deck, plan);
        if (files.length > 1) files.push(await exportJpgArchive(deck, files));
      } else {
        const { exportPdf } = await import('./deck-export-pdf.js');
        files = [await exportPdf(deck, plan)];
      }
      if (!active.current) return;
      const links = files.map(({ name, blob }) => {
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        return { url, name };
      });
      setDownloads(links);
      if (links.length === 1) startDownload(links[0]);
    } catch {
      if (active.current) setFailure('No pudimos preparar el archivo. Volvé a intentar.');
    } finally {
      if (active.current) setBusy(false);
    }
  }

  const buttonLabel = jpg ? plan.pages > 1 ? 'Preparar JPG' : 'Descargar JPG' : 'Descargar PDF';
  return <Modal title="Exportar mazo" onClose={onClose} busy={busy}>
    <form className="form-stack deck-export" onSubmit={generate}>
      <fieldset className="export-options" disabled={busy}>
        <legend>Qué querés exportar</legend>
        {options.map(({ value, title, description, icon: Icon }) => <label key={value} className="export-option">
          <input type="radio" name="export-option" value={value} checked={option === value} onChange={() => change(setOption, value)} />
          <span><Icon size={20} aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span></span>
        </label>)}
      </fieldset>
      {!jpg && <fieldset className="deck-format export-layout" disabled={busy}>
        <legend>Formato del PDF</legend>
        <div>
          <label><input type="radio" name="export-layout" value="list" checked={layout === 'list'} onChange={() => change(setLayout, 'list')} /><span>Listado compacto</span></label>
          <label><input type="radio" name="export-layout" value="proxy" checked={layout === 'proxy'} onChange={() => change(setLayout, 'proxy')} /><span>Proxies A4</span></label>
        </div>
      </fieldset>}
      <div className="export-summary" aria-live="polite">
        {jpg && plan.pages > 0 && <GridPreview count={plan.rows.length} />}
        <div>
          {plan.pages ? <p><strong>{number.format(plan.copies)} copias</strong> · {number.format(plan.pages)} {jpg ? (plan.pages === 1 ? 'imagen' : 'imágenes') : (plan.pages === 1 ? 'hoja A4' : 'hojas A4')}</p>
            : <p>{option === 'deck' ? 'El mazo no tiene copias para imprimir.' : 'No hay faltantes identificados.'}</p>}
          {proxy && !tooLarge && plan.pages > 0 && <small>Una tarjeta por copia, con marcas de corte. Imprimí al 100%.</small>}
          {tooLarge && <small>Para más de {proxyCopyLimit} copias, elegí Listado compacto.</small>}
          {deck.totals.pending > 0 && <small>{option === 'deck' ? proxy ? 'Las líneas sin cantidad quedan en el listado compacto.' : 'Las entradas sin resolver salen marcadas para revisar.' : 'Revisá las entradas sin resolver en el mazo.'}</small>}
        </div>
      </div>
      {failure && <Failure>{failure}</Failure>}
      {downloads.length > 0 && <div className="export-downloads" aria-label="Archivos listos">
        {downloads.length === 1 ? <a href={downloads[0].url} download={downloads[0].name}>Descargar de nuevo</a> : downloads.map(({ url, name }, index) => (
          <a className="button secondary" key={name} href={url} download={name}>
            {index === downloads.length - 1 ? 'Todos en ZIP' : `JPG ${index + 1}`}
          </a>
        ))}
      </div>}
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cerrar</button>
        <button className="button primary" disabled={busy || tooLarge || !plan.pages}>
          <Download size={17} aria-hidden="true" /> {busy ? 'Preparando…' : buttonLabel}
        </button>
      </div>
    </form>
  </Modal>;
}
