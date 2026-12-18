import React, { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Camera, ImagePlus, ScanLine, Search, X } from 'lucide-react';
import { collectorNumber } from '../shared/card-code.js';
import { api, date, finishLabel, number, setColors } from './api.js';
import { PriceBreakdown, priceText } from './prices.jsx';
import { captureCard, openCardPhoto, recognizeCard, scanCamera } from './scan-image.js';
import { CardGlyph, Failure, Modal } from './ui.jsx';

const languages = [['EN', 'Inglés'], ['ES', 'Español'], ['FR', 'Francés'], ['ZH', 'Chino'], ['KO', 'Coreano'], ['JA', 'Japonés'], ['OTRO', 'Otro']];

function useCamera(video, onError) {
  const sequence = useRef(0);
  const stream = useRef(null);
  const [state, setState] = useState('closed');

  const stop = useCallback(() => {
    sequence.current += 1;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, [video]);

  useEffect(() => stop, [stop]);

  const close = useCallback(() => {
    stop();
    setState('closed');
  }, [stop]);

  const open = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('La cámara necesita HTTPS y un navegador compatible. También podés usar una foto.');
      return;
    }
    const current = ++sequence.current;
    setState('opening');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      });
      if (current !== sequence.current || !video.current) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = media;
      const track = media.getVideoTracks()[0];
      if (track?.getCapabilities?.().focusMode?.includes('continuous')) {
        const constraints = track.getConstraints();
        void track.applyConstraints({ ...constraints, advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      video.current.srcObject = media;
      await video.current.play();
      if (current === sequence.current) setState('open');
    } catch (error) {
      if (current !== sequence.current) return;
      close();
      onError(error.name === 'NotAllowedError'
        ? 'El navegador no tiene permiso para usar la cámara. Podés habilitarlo o elegir una foto.'
        : 'No pudimos abrir la cámara. Podés elegir una foto o ingresar el código.');
    }
  }, [close, onError, video]);

  return { state, open, close };
}

function CardResult({ result, previousName, onChange, onReset, onInventory, onExpired }) {
  const { owned, catalog, set, number: cardNumber, language: readLanguage } = result;
  const [cards, setCards] = useState(owned);
  const [candidateId, selectCandidate] = useState(catalog.candidates.length === 1 ? catalog.candidates[0].id : '');
  const [name, setName] = useState(owned[0]?.name || (catalog.candidates.length === 1 ? catalog.candidates[0].name : previousName));
  const [language, chooseLanguage] = useState(readLanguage || (owned.length === 1 ? owned[0].language : 'EN'));
  const [finish, chooseFinish] = useState(owned.length === 1 ? owned[0].finish : '');
  const [quantity, setQuantity] = useState('1');
  const [confirmSale, setConfirmSale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, reportFailure] = useState('');
  const [notice, reportNotice] = useState('');
  const pending = useRef(false);
  const operation = useRef(null);
  const candidate = catalog.candidates.find(item => item.id === candidateId);
  const exact = cards.find(card => card.language === language && card.finish === finish);
  const total = cards.reduce((sum, card) => sum + card.quantity, 0);
  const market = candidate?.prices.find(item => item.language === language && item.finish === finish);
  const quote = market?.source === 'rifthunt' ? market : null;
  const cents = quote ? quote.listedMedian : market?.cents ?? exact?.referenceCents ?? null;
  const savedName = exact?.name || name.trim();
  const amount = Number(quantity);
  const validQuantity = Number.isInteger(amount) && amount > 0 && amount <= 9999;

  async function move(kind) {
    if (pending.current || !finish || !validQuantity) return;
    pending.current = true;
    reportFailure('');
    reportNotice('');
    setSaving(true);
    const path = exact ? `/collection/${exact.id}/movements` : '/collection';
    const data = exact ? { kind, quantity: amount } : {
      name: savedName, setCode: set.code, number: cardNumber, language, finish, quantity: amount,
    };
    const key = JSON.stringify([path, data]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    try {
      const update = await api(path, { method: 'POST', body: { ...data, operationId: operation.current.id } });
      onInventory(update);
      setCards(update.cards.filter(card => card.setCode === set.code && card.number === cardNumber));
      operation.current = null;
      setConfirmSale(false);
      reportNotice(kind === 'sale' ? 'Venta registrada.' : 'Copias agregadas a tu colección.');
    } catch (error) {
      if (error.status === 401) onExpired();
      reportFailure(error.message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="scan-result">
      <div className="scan-found">
        <CardGlyph color={setColors[set.code]} />
        <div><h2>{savedName || 'Confirmá la carta'}</h2><p>{set.name} · {set.code}-{cardNumber}</p></div>
        <button type="button" className="button secondary compact" onClick={onChange} disabled={saving}>Corregir código</button>
      </div>
      <form className="form-stack" onSubmit={event => { event.preventDefault(); void move('add'); }}>
        {catalog.candidates.length > 1 && <label>Coincidencia del catálogo
          <select value={candidateId} onChange={event => {
            selectCandidate(event.target.value);
            const chosen = catalog.candidates.find(item => item.id === event.target.value);
            if (chosen) setName(chosen.name);
          }}>
            <option value="">Elegí una coincidencia</option>
            {catalog.candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {!exact && <label>Nombre de la carta
          <input maxLength={120} required value={name} onChange={event => setName(event.target.value)} placeholder="Confirmá el nombre impreso" />
        </label>}
        <div className="fields">
          <label>Acabado<select required value={finish} onChange={event => chooseFinish(event.target.value)}>
            <option value="">Elegí el acabado</option>
            {Object.entries(finishLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Idioma<select value={language} onChange={event => chooseLanguage(event.target.value)}>
            {languages.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        <div className="scan-stats">
          <div><span>{finish ? 'Copias de esta variante' : 'Copias de todos los acabados e idiomas'}</span><strong>{number.format(finish ? exact?.quantity ?? 0 : total)}</strong></div>
          <div><span>{quote ? 'Listed Median · USD' : market ? 'JustTCG · Mercado, Near Mint' : cents !== null ? 'Referencia manual · USD' : 'Precio por copia'}</span>
            <strong>{priceText(cents, finish ? 'Sin precio' : 'Elegí un acabado')}</strong>
            {!quote && market?.timestamp && <small>{date.format(new Date(market.timestamp))}</small>}
          </div>
        </div>
        {quote && <details className="price-details">
          <summary>Otros precios · {finishLabel[finish]}</summary>
          <PriceBreakdown quote={quote} referenceCents={exact?.referenceCents} />
        </details>}
        {catalog.state === 'unavailable' && <p className="hint">La fuente de precios no respondió. Podés seguir con la colección.</p>}
        <label>Cantidad<input type="number" min="1" max="9999" step="1" required value={quantity} onChange={event => setQuantity(event.target.value)} /></label>
        {failure && !confirmSale && <Failure>{failure}</Failure>}
        {notice && <p className="confirmation" role="status">{notice}</p>}
        <div className="scan-actions">
          <button className="button primary" disabled={saving || !finish || !savedName || !validQuantity}>Agregar a la colección</button>
          {exact?.quantity > 0 && <button type="button" className="button secondary" disabled={saving || !validQuantity || amount > exact.quantity}
            onClick={() => { reportFailure(''); setConfirmSale(true); }}>Marcar como vendida</button>}
          <button type="button" className="button secondary" onClick={onReset} disabled={saving}>Escanear otra</button>
        </div>
      </form>
      {confirmSale && <Modal title="Registrar venta" busy={saving} onClose={() => setConfirmSale(false)}>
        <p className="confirmation">Vas a registrar {number.format(amount)} {amount === 1 ? 'copia vendida' : 'copias vendidas'} de {savedName}.</p>
        {failure && <Failure>{failure}</Failure>}
        <div className="form-actions">
          <button className="button secondary" disabled={saving} onClick={() => setConfirmSale(false)}>Cancelar</button>
          <button className="button primary" disabled={saving} onClick={() => void move('sale')}>Confirmar venta</button>
        </div>
      </Modal>}
    </section>
  );
}

export function Scanner({ sets, onInventory, onExpired }) {
  const video = useRef(null);
  const guide = useRef(null);
  const reading = useRef(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('');
  const [liveStatus, setLiveStatus] = useState('');
  const [landscape, setLandscape] = useState(false);
  const [proposals, setProposals] = useState([]);
  const [draft, setDraft] = useState({ setCode: sets[0].code, number: '' });
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const [manual, setManual] = useState(false);
  const [cameraRun, setCameraRun] = useState(0);
  const { state: cameraState, open: openCamera, close: closeCamera } = useCamera(video, setError);
  useEffect(() => () => reading.current?.abort(), []);
  useEffect(() => { void openCamera(); }, [cameraRun, openCamera]);

  async function lookup(code, signal) {
    const params = new URLSearchParams({ setCode: code.setCode, number: code.number });
    const found = await api(`/scan/card?${params}`, { signal });
    signal.throwIfAborted();
    setResult({ ...found, language: code.language });
  }

  async function run(task) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setError('');
    try {
      await task(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason.status === 401) onExpired();
      else {
        setError(reason.message);
        setManual(true);
      }
    } finally {
      if (!controller.signal.aborted) setStage('');
    }
  }

  async function showRecognition(recognition, signal) {
    signal.throwIfAborted();
    setName(recognition.name);
    setProposals(recognition.codes);
    const first = recognition.codes[0];
    if (first) setDraft(first);
    if (recognition.needsConfirmation) {
      setError(first ? 'Leímos parte del código. Confirmalo o corregilo para buscar la carta.'
        : 'No pudimos leer el código. Probá de nuevo con la carta más cerca y sin reflejos.');
      setManual(true);
      return;
    }
    if (recognition.codes.length === 1) {
      setStage('Buscando la carta…');
      await lookup(first, signal);
    } else {
      if (!first) setError('No encontramos el código. Probá con más luz o escribilo a mano.');
      setManual(true);
    }
  }

  const showLiveResult = useEffectEvent(recognition => {
    closeCamera();
    void run(signal => showRecognition(recognition, signal));
  });

  useEffect(() => {
    if (cameraState !== 'open') return;
    const controller = new AbortController();
    const { signal } = controller;
    setLiveStatus('Preparando el escáner…');
    const frame = () => video.current?.srcObject && video.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      ? captureCard(video.current, guide.current) : null;
    void scanCamera(frame, {
      signal, sets,
      ready: () => setLiveStatus('Escaneando…'),
      slow: () => setLiveStatus('Alineá el código con la marca dorada y sostené la carta quieta.'),
      async findName(name) {
        const query = new AbortController();
        const cancel = () => query.abort();
        const timeout = setTimeout(cancel, 3000);
        signal.addEventListener('abort', cancel, { once: true });
        try {
          const { cards } = await api(`/scan/name?${new URLSearchParams({ name })}`, { signal: query.signal });
          return cards;
        } catch {
          return [];
        } finally {
          clearTimeout(timeout);
          signal.removeEventListener('abort', cancel);
        }
      },
    }).then(recognition => {
      if (!signal.aborted && video.current?.srcObject) showLiveResult(recognition);
    }).catch(() => {
      if (signal.aborted) return;
      closeCamera();
      setError('La lectura en vivo se interrumpió. Probá de nuevo o elegí una foto.');
      setManual(true);
    });
    return () => controller.abort();
  }, [cameraState, closeCamera, sets]);

  async function scanPhoto(file) {
    closeCamera();
    await run(async signal => {
      setStage('Preparando la lectura…');
      let recognition;
      try {
        const card = await openCardPhoto(file);
        recognition = await recognizeCard(card, { signal, sets, stage: setStage });
      } catch (reason) {
        if (reason.name === 'AbortError') throw reason;
        throw new Error('No pudimos leer la imagen. Probá otra foto o ingresá el código.');
      }
      await showRecognition(recognition, signal);
    });
  }

  function search(code) {
    const normalized = collectorNumber(code.setCode, code.number);
    if (!normalized) {
      setError('Ingresá el número que aparece al pie, por ejemplo 030 o 030A.');
      return;
    }
    closeCamera();
    void run(async signal => {
      setStage('Buscando la carta…');
      const language = code.number === normalized ? code.language : undefined;
      await lookup({ ...code, number: normalized, language }, signal);
    });
  }

  function reset() {
    reading.current?.abort();
    setError('');
    setStage('');
    setResult(null);
    setName('');
    setProposals([]);
    setDraft({ setCode: sets[0].code, number: '' });
    setManual(false);
    setCameraRun(value => value + 1);
  }

  if (result) return <>
    <div className="page-title"><h1>Escáner</h1></div>
    <CardResult result={result} previousName={name} onInventory={onInventory} onExpired={onExpired}
      onReset={reset} onChange={() => { setResult(null); setManual(true); }} />
  </>;

  return (
    <>
      <div className="page-title"><h1>Escanear carta</h1></div>
      <div className="scanner">
        <div className={`scanner-view ${cameraState === 'open' ? 'camera-open' : ''}`}>
          <video ref={video} muted playsInline aria-label="Vista previa de la cámara" />
          <div ref={guide} className={`scan-guide${landscape ? ' scan-guide-wide' : ''}`} aria-hidden="true">
            <i /><i /><i /><i /><span />
          </div>
          {cameraState !== 'open' && <ScanLine className="scan-placeholder" size={42} aria-hidden="true" />}
          {cameraState === 'open' && <button className="button secondary compact scanner-orientation" type="button"
            aria-pressed={landscape} onClick={() => setLandscape(value => !value)}>Battlefield</button>}
          {cameraState === 'open' && <button className="icon-button scanner-close" type="button" aria-label="Cerrar cámara" onClick={closeCamera}><X size={19} /></button>}
        </div>
        <p className="scanner-hint">Llená el marco con la carta y dejá visible el código de la esquina inferior izquierda.</p>
        {cameraState === 'open' && <p role="status" className="scanner-hint">{liveStatus || 'Preparando el escáner…'}</p>}
        {cameraState === 'opening' && <p role="status" className="scanner-hint">Abriendo cámara…</p>}
        {stage && <p role="status" className="confirmation">{stage}</p>}
        {error && <Failure>{error}</Failure>}
        <div className="scan-actions">
          {cameraState === 'closed' && <button className="button primary" disabled={Boolean(stage)} onClick={() => {
            setError('');
            setManual(false);
            void openCamera();
          }}><Camera size={18} /> Abrir cámara</button>}
          <label className="button secondary photo-button"><ImagePlus size={18} /> Usar una foto
            <input type="file" accept="image/*" disabled={Boolean(stage)} onClick={closeCamera} onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void scanPhoto(file);
            }} />
          </label>
          <button type="button" className="button secondary" disabled={Boolean(stage)} onClick={() => {
            closeCamera();
            setManual(value => !value);
          }}><Search size={17} /> Escribir el código</button>
        </div>
        {manual && <form className="scan-manual form-stack" onSubmit={event => { event.preventDefault(); search(draft); }}>
          {proposals.length > 1 && <div className="form-stack"><p>Hay varias coincidencias. Elegí el código que figura en tu carta.</p>
            <div className="scan-actions">{proposals.map(code => <button type="button" key={`${code.setCode}-${code.number}`}
              className="button secondary" disabled={Boolean(stage)} onClick={() => { setDraft(code); search(code); }}>{code.setCode}-{code.number}</button>)}</div>
          </div>}
          <div className="fields">
            <label>Set<select value={draft.setCode} onChange={event => setDraft({ setCode: event.target.value, number: draft.number })}>
              {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
            </select></label>
            <label>Número de coleccionista<input required placeholder="030" maxLength={32} value={draft.number}
              onChange={event => setDraft({ setCode: draft.setCode, number: event.target.value })} /></label>
          </div>
          <button className="button secondary" disabled={Boolean(stage)}>Buscar carta</button>
        </form>}
      </div>
    </>
  );
}
