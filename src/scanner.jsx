import React, { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Minus, Pencil, Plus, RectangleVertical, ScanLine, Search, Tag, X } from 'lucide-react';
import { cardLanguageOptions, defaultPreferences, isChinese, visibleCardLanguage } from '../shared/account.js';
import { cardReadingModels } from '../shared/scan-languages.js';
import { collectorNumber } from '../shared/card-code.js';
import { scanCodes } from './scan-text.js';
import { api, date, finishLabel, number } from './api.js';
import { HiMarketBreakdown, hiMarketQuote, HiMarketSource, PriceBreakdown, priceText } from './prices.jsx';
import { captureCard, openCardPhoto, recognizeCard, scanCamera } from './scan-image.js';
import { suggestedFinish, suggestedPrinting } from './scan-finish.js';
import { CardArt, Failure, FinishField, Modal } from './ui.jsx';

const scanModes = [
  { value: 'code', label: 'Escribir el código', Icon: Search },
  { value: 'camera', label: 'Cámara', Icon: Camera },
  { value: 'photo', label: 'Usar una foto', Icon: ImagePlus },
];

function CodeFields({ sets, draft, onChange, disabled }) {
  return <>
    <label>Set<select value={draft.setCode} onChange={event => onChange({ setCode: event.target.value, number: draft.number })} disabled={disabled}>
      {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
    </select></label>
    <label>Número de coleccionista<input required placeholder="030" maxLength={32} value={draft.number} disabled={disabled}
      onChange={event => onChange({ setCode: draft.setCode, number: event.target.value })} /></label>
  </>;
}

async function scanQuery(path, signal) {
  signal.throwIfAborted();
  const query = new AbortController();
  const cancel = () => query.abort();
  const timeout = setTimeout(cancel, 3000);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await api(path, { signal: query.signal });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

async function findNames(name, signal, setCode, language) {
  try {
    const query = new URLSearchParams({ name, language });
    if (setCode) query.set('setCode', setCode);
    const { cards } = await scanQuery(`/scan/name?${query}`, signal);
    return cards;
  } catch {
    return [];
  }
}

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

const editionLabels = { promo: 'Promo', top8: 'Top 8', champion: 'Champion', launch: 'Launch Exclusive',
  metal: 'Metal', alternate: 'Arte alternativo', overnumbered: 'Overnumbered', signature: 'Signature', showcase: 'Showcase' };

function cardTitle(name) {
  return String(name ?? '').replace(/\s*\((?:promo|top\s*8|champion|metal|launch exclusive|signature|showcase|overnumbered|alternate art)\)\s*$/i, '').trim();
}

function ScanHeading({ title, detected = false }) {
  return <div className="page-title scan-heading">
    <h1>{title}</h1>
    {detected && <>
      <span className="scan-success" aria-hidden="true"><Check size={19} strokeWidth={2.7} /></span>
      <span className="sr-only" role="status">Carta reconocida.</span>
    </>}
  </div>;
}

function CardResult({ result, previousName, sets, stage, error, preferredLanguage, onChange, onReset, onAdded, onInventory, onExpired }) {
  const { owned, catalog, set, number: cardNumber, language: readLanguage } = result;
  const suggested = suggestedPrinting(catalog.candidates, result);
  const [cards, setCards] = useState(owned);
  const [selectedPrinting, selectCandidate] = useState(null);
  const [enteredName, setName] = useState(null);
  const [selectedLanguage, chooseLanguage] = useState(null);
  const candidateId = selectedPrinting ?? suggested?.id ?? '';
  const language = selectedLanguage ?? readLanguage ?? (owned.length === 1 ? owned[0].language : preferredLanguage);
  const [requiredFinish, chooseFinish] = useState(null);
  const [quantity, setQuantity] = useState('1');
  const quantityId = useId();
  const [codeDraft, setCodeDraft] = useState(null);
  const [confirmSale, setConfirmSale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, reportFailure] = useState('');
  const [notice, reportNotice] = useState('');
  const pending = useRef(false);
  const operation = useRef(null);
  const candidate = catalog.candidates.find(item => item.id === candidateId);
  const printingRequired = catalog.candidates.length > 0 || result.promo;
  const printingReady = !printingRequired || Boolean(candidateId);
  const matchingPromo = catalog.candidates.some(item => item.promo && (!result.stamp || result.stamp === 'promo' || item.edition === result.stamp));
  const missingPromo = candidateId === 'manual-promo';
  const setCode = candidate?.setCode ?? (missingPromo ? 'PR' : set.code);
  const cardNo = candidate?.number ?? cardNumber;
  const printingId = candidate?.setCode ? candidate.id : undefined;
  const finishes = candidate?.finishes ?? [];
  const autoFinish = suggestedFinish(candidate, result.foilEvidence);
  const hasManualFinish = requiredFinish !== null && (!requiredFinish || !finishes.length || finishes.includes(requiredFinish));
  const finish = finishes.length === 1 ? finishes[0] : hasManualFinish ? requiredFinish : autoFinish.value;
  const copies = printingReady ? cards.filter(card => card.setCode === setCode && card.number === cardNo
    && (printingId ? card.printingId === printingId || (!card.printingId && candidate.acceptsLegacy) : !card.printingId)) : [];
  const finishedCopies = copies.filter(card => card.finish === finish);
  const chineseCopies = language === 'ZH' ? finishedCopies.filter(card => isChinese(card.language)) : [];
  const exact = finishedCopies.find(card => card.language === language)
    ?? (isChinese(language) ? finishedCopies.find(card => card.language === 'ZH') : undefined)
    ?? (chineseCopies.length === 1 ? chineseCopies[0] : undefined);
  const total = copies.reduce((sum, card) => sum + card.quantity, 0);
  const market = candidate?.prices.find(item => item.language === language && item.finish === finish);
  const quote = market?.source === 'rifthunt' ? market : null;
  const localized = hiMarketQuote(candidate?.hiMarketPrices, language, finish);
  const englishPrice = language === 'EN' ? null
    : candidate?.prices.find(item => item.language === 'EN' && item.finish === finish && item.source === 'rifthunt');
  const marketCents = quote ? quote.listedMedian ?? quote.market : market?.cents;
  const showLocalized = localized && marketCents == null;
  const cents = marketCents ?? exact?.referenceCents ?? englishPrice?.listedMedian;
  const priceLabel = quote?.listedMedian != null ? 'Listed Median' : quote?.market != null ? 'Market Price'
    : market?.cents != null ? 'JustTCG · Mercado, Near Mint'
      : exact?.referenceCents != null ? 'Referencia manual' : englishPrice?.listedMedian != null ? 'Listed Median · referencia en inglés' : 'Precio por copia';
  const name = enteredName ?? (candidate?.name || catalog.candidates[0]?.name || owned[0]?.name || previousName || '');
  const savedName = exact?.name || name.trim();
  const titles = new Set(catalog.candidates.map(item => cardTitle(item.name)).filter(Boolean));
  const title = titles.size === 1 ? [...titles][0] : cardTitle(candidate?.name || previousName || name);
  const edition = missingPromo ? 'Promo' : candidate ? editionLabels[candidate.edition] || 'Edición del set' : '';
  const codeTotal = candidate?.total ?? result.total;
  const shownCode = codeTotal ? setCode + '-' + cardNo + '/' + codeTotal : setCode + '-' + cardNo;
  const amount = Number(quantity);
  const validQuantity = Number.isInteger(amount) && amount > 0 && amount <= 9999;
  const busy = saving || Boolean(stage);

  async function updateCode() {
    if (busy || !codeDraft) return;
    if (await onChange(codeDraft)) setCodeDraft(null);
  }

  function stepQuantity(delta) {
    setQuantity(value => String(Math.max(1, Math.min(9999, (Number(value) || 1) + delta))));
  }

  async function move(kind) {
    if (busy || codeDraft || pending.current || !printingReady || !finish || !validQuantity || !savedName) return;
    pending.current = true;
    reportFailure('');
    reportNotice('');
    setSaving(true);
    const path = exact ? `/collection/${exact.id}/movements` : '/collection';
    const data = exact ? { kind, quantity: amount } : {
      name: savedName, setCode, number: cardNo, printingId, language, finish, quantity: amount,
    };
    const key = JSON.stringify([path, data]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    try {
      const update = await api(path, { method: 'POST', body: { ...data, operationId: operation.current.id } });
      onInventory(update);
      operation.current = null;
      if (kind === 'add') {
        onAdded({ setCode, number: cardNo, name: savedName, amount });
        return;
      }
      setCards(update.cards);
      setConfirmSale(false);
      reportNotice('Venta registrada.');
    } catch (error) {
      if (error.status === 401) onExpired();
      reportFailure(error.message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return <>
    <ScanHeading title={title || 'Confirmá la carta'} detected={result.detected && Boolean(title)} />
    <section className="scan-result">
      <form className="form-stack" onSubmit={event => { event.preventDefault(); void move('add'); }}>
        <div className="scan-code">
          <div className="scan-code-text"><span>Código</span><strong>{shownCode}</strong></div>
          <button className="icon-button scan-pencil" type="button" aria-label={codeDraft ? 'Cancelar edición del código' : 'Editar código'}
            title={codeDraft ? 'Cancelar edición del código' : 'Editar código'} aria-expanded={Boolean(codeDraft)}
            onClick={() => setCodeDraft(codeDraft ? null : { setCode, number: cardNo })} disabled={busy}>
            {codeDraft ? <X size={16} aria-hidden="true" /> : <Pencil size={16} aria-hidden="true" />}
          </button>
        </div>
        {codeDraft && <div className="scan-code-editor" onKeyDown={event => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            void updateCode();
          }
        }}>
          <div className="fields"><CodeFields sets={sets} draft={codeDraft} onChange={setCodeDraft} disabled={busy} /></div>
          <button className="button secondary compact" type="button" disabled={busy} onClick={updateCode}>Buscar carta</button>
        </div>}
        <div className="scan-found">
          <div className="scan-card-art">
            <CardArt id={candidate?.id ?? result.imageId ?? catalog.candidates[0]?.id} setCode={setCode} detailed eager />
          </div>
          <div className="scan-card-controls">
            {(catalog.candidates.length > 1 || (printingRequired && !suggested)) ? <label>Impresión
              <select value={candidateId} disabled={busy} onChange={event => {
                selectCandidate(event.target.value);
                const chosen = catalog.candidates.find(item => item.id === event.target.value);
                if (chosen) setName(chosen.name);
                else if (event.target.value === 'manual-promo') setName(previousName || catalog.candidates[0]?.name || '');
                chooseFinish(null);
              }}>
                <option value="">Elegí la impresión</option>
                {catalog.candidates.map(item => <option key={item.id} value={item.id}>{item.name}
                  {item.setCode && ' · ' + item.setCode + '-' + item.number + (item.total ? '/' + item.total : '') + ' · ' + (editionLabels[item.edition] || 'Edición del set')}</option>)}
                {result.promo && !matchingPromo && <option value="manual-promo">Promo sin coincidencia en el catálogo</option>}
              </select>
            </label> : <label>Impresión<input readOnly value={edition || 'Sin confirmar'} /></label>}
            {!candidate?.name && !exact && <label>Nombre de la carta
              <input maxLength={120} required value={name} onChange={event => setName(event.target.value)} placeholder="Confirmá el nombre impreso" />
            </label>}
            <FinishField finishes={finishes} value={finish} onChange={chooseFinish} disabled={!printingReady || busy} />
            {!hasManualFinish && autoFinish.by === 'camera' && <p className="hint">Posible foil. Revisá el acabado.</p>}
            <label>Idioma<select value={visibleCardLanguage(language)} onChange={event => chooseLanguage(event.target.value)} disabled={busy}>
              {cardLanguageOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </div>
        </div>
        <div className="scan-quantity">
          <label htmlFor={quantityId}>Cantidad</label>
          <div className="scan-stepper">
            <button type="button" className="icon-button" aria-label="Reducir cantidad" title="Reducir cantidad"
              onClick={() => stepQuantity(-1)} disabled={busy || amount <= 1}><Minus size={16} aria-hidden="true" /></button>
            <input id={quantityId} type="number" inputMode="numeric" min="1" max="9999" step="1" required value={quantity}
              onChange={event => setQuantity(event.target.value)} disabled={busy} />
            <button type="button" className="icon-button" aria-label="Aumentar cantidad" title="Aumentar cantidad"
              onClick={() => stepQuantity(1)} disabled={busy || amount >= 9999}><Plus size={16} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="scan-stats">
          <div><span>{finish ? 'Copias' : 'Copias totales'}</span><strong>{number.format(finish ? exact?.quantity ?? 0 : total)}</strong></div>
          <div><span>{showLocalized ? localized.label : priceLabel}</span>
            <strong>{showLocalized ? localized.amount : priceText(cents, finish ? 'Sin precio' : 'Elegí un acabado')}</strong>
            {showLocalized && <small className="price-source">USD estimado · <HiMarketSource reference={localized} /></small>}
            {!quote && market?.timestamp && <small>{date.format(new Date(market.timestamp))}</small>}
          </div>
        </div>
        {(quote || localized || englishPrice) && <details className="price-details">
          <summary>Otros precios · {finishLabel[finish]}</summary>
          {quote && <PriceBreakdown quote={quote} referenceCents={exact?.referenceCents} showListedMedian={quote.listedMedian == null} />}
          {localized && <HiMarketBreakdown reference={localized} />}
          {!quote && !englishPrice && exact?.referenceCents != null && <dl className="price-metrics">
            <div><dt>Referencia manual</dt><dd>{priceText(exact.referenceCents)}</dd></div>
          </dl>}
          {englishPrice && <div className="collection-price-reference">
            <p className="hint">Referencia de la misma impresión en inglés</p>
            <PriceBreakdown quote={englishPrice} referenceCents={exact?.referenceCents} showListedMedian />
          </div>}
        </details>}
        {catalog.state === 'unavailable' && <p className="hint">La fuente de precios no respondió. Podés seguir con la colección.</p>}
        {stage && <p className="hint" role="status">{stage}</p>}
        {codeDraft && error && <Failure>{error}</Failure>}
        {failure && !confirmSale && <Failure>{failure}</Failure>}
        {notice && <p className="confirmation" role="status">{notice}</p>}
        <div className="scan-result-actions">
          <button type="button" className="button secondary scan-icon" onClick={() => onReset()} disabled={busy}
            aria-label="Escanear otra" title="Escanear otra"><Camera size={22} aria-hidden="true" /></button>
          {exact?.quantity > 0 && <button type="button" className="button secondary scan-icon scan-sell" aria-label="Marcar como vendida" title="Marcar como vendida"
            disabled={busy || Boolean(codeDraft) || !validQuantity || amount > exact.quantity}
            onClick={() => { reportFailure(''); setConfirmSale(true); }}><Tag size={21} aria-hidden="true" /></button>}
          <button className="button primary scan-icon scan-add" aria-label="Agregar a la colección" title="Agregar a la colección"
            disabled={busy || Boolean(codeDraft) || !printingReady || !finish || !savedName || !validQuantity}>
            <RectangleVertical size={24} aria-hidden="true" /><Plus size={12} strokeWidth={2.8} aria-hidden="true" />
          </button>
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
  </>;
}

export function Scanner({ sets, onInventory, onExpired, preferredLanguage = defaultPreferences.cardLanguage }) {
  const video = useRef(null);
  const photoInput = useRef(null);
  const reading = useRef(null);
  const recentCard = useRef(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('');
  const [added, setAdded] = useState('');
  const [liveStatus, setLiveStatus] = useState('');
  const [proposal, setProposal] = useState(null);
  const [proposals, setProposals] = useState([]);
  const [draft, setDraft] = useState({ setCode: sets[0].code, number: '' });
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const [mode, setMode] = useState('camera');
  const [readingLanguage, setReadingLanguage] = useState(() => Object.hasOwn(cardReadingModels, preferredLanguage)
    ? visibleCardLanguage(preferredLanguage) : 'EN');
  const [cameraRun, setCameraRun] = useState(0);
  const { state: cameraState, open: openCamera, close: closeCamera } = useCamera(video, setError);
  useEffect(() => () => reading.current?.abort(), []);
  useEffect(() => { if (mode === 'camera') void openCamera(); }, [mode, cameraRun, openCamera]);

  function detailsFor(code, signal) {
    const params = new URLSearchParams({ setCode: code.setCode, number: code.number });
    if (code.total) params.set('total', code.total);
    return api(`/scan/card?${params}`, { signal });
  }

  function tentativeDetails(code, signal) {
    const request = new URLSearchParams({ setCode: code.setCode, number: code.number });
    if (code.total) request.set('total', code.total);
    return scanQuery(`/scan/card?${request}`, signal).catch(() => null);
  }

  async function run(task) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setError('');
    try {
      await task(controller.signal);
      return !controller.signal.aborted;
    } catch (reason) {
      if (controller.signal.aborted) return false;
      if (reason.status === 401) onExpired();
      else setError(reason.message);
      return false;
    } finally {
      if (!controller.signal.aborted) setStage('');
    }
  }

  async function showRecognition(recognition, signal) {
    signal.throwIfAborted();
    setName(recognition.name);
    setProposals(recognition.codes);
    if (recognition.codes.length !== 1) {
      const title = cardTitle(recognition.name);
      setProposal(recognition.detected && recognition.codes.length > 1 && title
        ? { title, imageId: recognition.imageId, setCode: recognition.codes[0].setCode } : null);
    }
    const first = recognition.codes[0];
    if (first) setDraft(first);
    if (recognition.needsConfirmation) {
      setError(first ? 'Leímos parte del código. Confirmalo o corregilo para buscar la carta.'
        : 'No pudimos leer el código. Probá de nuevo con la carta más cerca y sin reflejos.');
      return;
    }
    if (recognition.codes.length === 1) {
      setStage('Buscando la carta…');
      const found = recognition.details ?? await detailsFor(first, signal);
      signal.throwIfAborted();
      const hint = recognition.readingLanguage;
      const displayed = { ...found, language: first.language ?? (hint === 'EN' ? undefined : hint), promo: first.promo || Boolean(recognition.stamp),
        stamp: recognition.stamp, foilEvidence: recognition.foilEvidence, detected: recognition.detected, total: first.total, imageId: recognition.imageId };
      setResult(displayed);
      if (recognition.readFinePrint) {
        void recognition.readFinePrint(signal).then(extra => {
          if (signal.aborted) return;
          setResult(current => current === displayed ? {
            ...current, promo: current.promo || extra.promo, stamp: current.stamp || extra.stamp,
            language: first.language || extra.language || current.language,
          } : current);
        }).catch(() => {});
      }
    } else {
      if (!first) setError('No encontramos el código. Probá con más luz o escribilo a mano.');
      if (recognition.codes.length > 1) setMode('code');
    }
  }

  const showLiveResult = useEffectEvent(recognition => {
    closeCamera();
    void run(signal => showRecognition({ ...recognition, readingLanguage, detected: !recognition.needsConfirmation }, signal));
  });

  useEffect(() => {
    if (cameraState !== 'open') return;
    const controller = new AbortController();
    const { signal } = controller;
    setLiveStatus('Preparando el escáner…');
    const frame = maxSize => video.current?.srcObject && video.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      ? captureCard(video.current, maxSize) : null;
    void scanCamera(() => frame(), {
      signal, sets, readingLanguage, getVisualFrame: () => frame(420),
      getDetails: code => tentativeDetails(code, signal),
      skip: code => recentCard.current?.until > Date.now() && recentCard.current.codes.includes(`${code.setCode}-${code.number}`),
      ready: () => setLiveStatus('Escaneando…'),
      slow: () => setLiveStatus('Acercá la carta y, si hay reflejo, inclinala apenas.'),
      findName: (name, setCode) => findNames(name, signal, setCode, readingLanguage),
    }).then(recognition => {
      if (!signal.aborted && video.current?.srcObject) showLiveResult(recognition);
    }).catch(() => {
      if (signal.aborted) return;
      closeCamera();
      setError('La lectura en vivo se interrumpió. Probá de nuevo o elegí una foto.');
    });
    return () => controller.abort();
  }, [cameraState, closeCamera, sets, readingLanguage]);

  async function scanPhoto(file) {
    closeCamera();
    await run(async signal => {
      setStage('Preparando la lectura…');
      let recognition;
      try {
        const card = await openCardPhoto(file);
        recognition = await recognizeCard(card, { signal, sets, readingLanguage, stage: setStage,
          getDetails: code => tentativeDetails(code, signal), findName: (name, setCode) => findNames(name, signal, setCode, readingLanguage) });
      } catch (reason) {
        if (reason.name === 'AbortError') throw reason;
        throw new Error('No pudimos leer la imagen. Probá otra foto o ingresá el código.');
      }
      await showRecognition({ ...recognition, readingLanguage, detected: !recognition.needsConfirmation }, signal);
    });
  }

  async function search(code, correction = false) {
    const normalized = collectorNumber(code.setCode, code.number);
    if (!normalized) {
      setError('Ingresá el número que aparece al pie, por ejemplo 030 o 030A.');
      return false;
    }
    closeCamera();
    return run(async signal => {
      setStage('Buscando la carta…');
      const language = code.number === normalized ? code.language : undefined;
      const parsed = scanCodes(`${code.setCode} ${code.number}`, sets).find(match => match.setCode === code.setCode && match.number === normalized);
      const total = code.total ?? parsed?.total;
      const promo = code.promo || parsed?.promo;
      await showRecognition({ codes: [{ ...code, number: normalized, language: language ?? parsed?.language, total, promo }], name: correction ? '' : name }, signal);
    });
  }

  function reset(notice = '') {
    reading.current?.abort();
    setError('');
    setStage('');
    setAdded(notice);
    setResult(null);
    setName('');
    setProposal(null);
    setProposals([]);
    setDraft({ setCode: sets[0].code, number: '' });
    setMode('camera');
    setCameraRun(value => value + 1);
  }

  function resumeAfterAdd(card) {
    recentCard.current = { until: Date.now() + 2500, codes: [`${card.setCode}-${card.number}`, `${result.set.code}-${result.number}`] };
    reset(`Agregaste ${number.format(card.amount)} ${card.amount === 1 ? 'copia' : 'copias'} de ${card.name}.`);
  }

  function selectMode(next) {
    if (next === 'camera' && mode === 'camera' && cameraState !== 'closed') return;
    reading.current?.abort();
    closeCamera();
    setStage('');
    setError('');
    setMode(next);
    if (next !== 'code') {
      setName('');
      setProposal(null);
      setProposals([]);
    }
    if (next === 'camera') setCameraRun(value => value + 1);
    if (next === 'photo') photoInput.current?.click();
  }

  if (result) return <CardResult key={result.set.code + '-' + result.number + '/' + (result.total ?? '')}
    result={result} previousName={name} sets={sets} preferredLanguage={preferredLanguage} stage={stage} error={error} onInventory={onInventory} onExpired={onExpired}
    onReset={reset} onAdded={resumeAfterAdd} onChange={code => search(code, true)} />;

  return <>
    <ScanHeading title={proposal?.title ?? 'Escanear carta'} detected={Boolean(proposal)} />
    {added && <p role="status" className="confirmation">{added}</p>}
    <div className="scanner">
      {mode === 'camera' && <>
        <div className={cameraState === 'open' ? 'scanner-view camera-open' : 'scanner-view'}>
          <video ref={video} muted playsInline aria-label="Vista previa de la cámara" />
          <div className="scan-guide" aria-hidden="true"><i /><i /><i /><i /></div>
          {cameraState !== 'open' && <ScanLine className="scan-placeholder" size={42} aria-hidden="true" />}
          {cameraState === 'open' && <button className="icon-button scanner-close" type="button"
            aria-label="Cerrar cámara" title="Cerrar cámara" onClick={closeCamera}><X size={19} aria-hidden="true" /></button>}
        </div>
        {!error && <p className="scanner-hint">Mostrá la carta completa, en vertical u horizontal.</p>}
        {cameraState === 'open' && <p role="status" className="scanner-hint">{liveStatus || 'Preparando el escáner…'}</p>}
        {cameraState === 'opening' && <p role="status" className="scanner-hint">Abriendo cámara…</p>}
      </>}
      {mode === 'photo' && !stage && !error && <p className="scanner-hint">Elegí una foto donde se vea la carta completa.</p>}
      {mode === 'code' && <form className="scan-manual form-stack" onSubmit={event => { event.preventDefault(); void search(draft); }}>
        {proposals.length > 1 && <div className="form-stack">
          {proposal?.imageId && <CardArt id={proposal.imageId} setCode={proposal.setCode} eager />}
          <p>Hay varias coincidencias. Elegí el código que figura en tu carta.</p>
          <div className="scan-actions">{proposals.map(code => <button type="button" key={code.setCode + '-' + code.number}
            className="button secondary" disabled={Boolean(stage)} onClick={() => { setDraft(code); void search(code); }}>
            {code.setCode}-{code.number}
          </button>)}</div>
        </div>}
        <div className="fields"><CodeFields sets={sets} draft={draft} onChange={setDraft} disabled={Boolean(stage)} /></div>
        <button className="button secondary" disabled={Boolean(stage)}>Buscar carta</button>
      </form>}
      {stage && <p role="status" className="confirmation">{stage}</p>}
      {error && <Failure>{error}</Failure>}
      {error && name && !proposals.length && readingLanguage !== 'EN' && <p className="scanner-hint">Texto leído · {name}</p>}
      {mode !== 'code' && <label className="select-chip scan-reading-language">
        <span>Idioma de lectura</span>
        <select value={readingLanguage} disabled={Boolean(stage)} onChange={event => setReadingLanguage(event.target.value)}>
          {cardLanguageOptions.filter(([key]) => Object.hasOwn(cardReadingModels, key))
            .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>}
      <div className="scan-modes" role="group" aria-label="Modo de escaneo">
        {scanModes.map(({ value, label, Icon }) => <button type="button" key={value}
          className="button secondary scan-icon" aria-label={label} title={label} aria-pressed={mode === value} onClick={() => selectMode(value)}>
          <Icon size={23} aria-hidden="true" />
        </button>)}
      </div>
      <input ref={photoInput} type="file" accept="image/*" hidden onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void scanPhoto(file);
      }} />
    </div>
  </>;
}
