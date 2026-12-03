import JASSUB from 'jassub';
import { AssDocument, wordsToEvents } from '../src/ass/index.js';
import { readFontInfo } from './font-name.js';
import { unzip } from './zip.js';
import { realign, wordsToText, withSentenceBreaks } from './realign.js';

// Fluxo: 1. locução (ElevenLabs, no Django) → 2. vídeo com a locução (Django/FFmpeg) →
// 3. legenda editável (prévia com JASSUB) → 4. vídeo final com a legenda gravada (Django/FFmpeg + libass).

const $ = (s) => document.querySelector(s);
const form = $('#form');
const video = $('#video');
const meta = { width: 1080, height: 1920, durationMs: 0 };

// ---------- API do backend ----------
async function api(path, { method = 'GET', json, body } = {}) {
  const init = { method };
  if (json) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(json);
  } else if (body) init.body = body;
  const res = await fetch(path, init);
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: [500, 502, 503, 504].includes(res.status) ? 'backend fora do ar: rode "venv/bin/python manage.py runserver" em backend/' : text.slice(0, 300) };
  }
  if (!res.ok && !data.error && [500, 502, 503, 504].includes(res.status) && !text) data.error = 'backend fora do ar: rode "venv/bin/python manage.py runserver" em backend/';
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data;
}

const fmtSec = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const fmtInt = (n) => n.toLocaleString('pt-BR');

function setStatus(el, msg, error = false) {
  el.textContent = msg;
  el.classList.toggle('error', error);
}

/** Roda uma ação longa mostrando o tempo decorrido. */
async function withProgress(button, statusEl, label, fn) {
  button.disabled = true;
  const t0 = performance.now();
  const secs = () => Math.round((performance.now() - t0) / 1000);
  setStatus(statusEl, `${label}…`);
  const tick = setInterval(() => setStatus(statusEl, `${label}… ${secs()} s`), 500);
  try {
    const result = await fn();
    return { result, seconds: (performance.now() - t0) / 1000 };
  } catch (err) {
    setStatus(statusEl, err.message, true);
    console.error(err);
    return null;
  } finally {
    clearInterval(tick);
    button.disabled = false;
  }
}

// ---------- passos ----------
const cards = { 1: $('#cardVoice'), 2: $('#cardVideo'), 3: form };
function setStep(step) {
  for (const li of document.querySelectorAll('#steps li')) {
    const n = Number(li.dataset.step);
    li.classList.toggle('current', n === step || (step === 3 && n === 4));
    li.classList.toggle('done', n < step);
  }
  for (const [n, card] of Object.entries(cards)) {
    card.classList.toggle('locked', Number(n) > step);
    card.classList.toggle('done', Number(n) < step);
  }
  $('#pillVoice').textContent = step > 1 ? '✓ Pronta' : '✎ Editando…';
  $('#pillVideo').textContent = step > 2 ? '✓ Pronto' : step === 2 ? '✎ Editando…' : 'Aguardando locução';
  $('#pillSubs').textContent = step === 3 ? '✎ Editando…' : 'Aguardando vídeo';
}

// =====================================================================
// 1. Locução
// =====================================================================
let config = { max_characters: 10000, models: [], languages: [] };
let narration = null;
const voiceSelect = $('#voice');
const voiceIdInput = $('#voiceId');
const textInput = $('#text');

function syncVoiceForm() {
  const n = textInput.value.length;
  $('#counter').textContent = `${fmtInt(n)} / ${fmtInt(config.max_characters)}`;
  $('#counter').classList.toggle('over', n > config.max_characters);
  const speed = Number($('#speed').value);
  $('#speedOut').value = `${speed.toFixed(2).replace('.', ',')}x`;
  $('#speed').style.setProperty('--fill', `${((speed - 0.7) / 0.6) * 100}%`);
  voiceIdInput.hidden = voiceSelect.value !== '__manual';
}
$('#voiceForm').addEventListener('input', syncVoiceForm);

async function loadConfig() {
  config = await api('/api/config/');
  $('#model').replaceChildren(...config.models.map((m) => new Option(m.name, m.id)));
  $('#language').replaceChildren(...config.languages.map((l) => new Option(l.name, l.code)));
  $('#noKey').hidden = config.has_api_key;
  $('#generate').disabled = !config.has_api_key;
  voiceIdInput.value = config.default_voice_id;
  await loadVoices();
  syncVoiceForm();
}

async function loadVoices() {
  const manual = new Option('Outra voz (informar o ID)…', '__manual');
  if (!config.has_api_key) {
    voiceSelect.replaceChildren(manual);
    return;
  }
  try {
    const { voices } = await api('/api/voices/');
    voiceSelect.replaceChildren(
      ...voices.map((v) => new Option(v.details ? `${v.name} · ${v.details}` : v.name, v.id)),
      manual,
    );
    const preferred = voices.find((v) => v.id === config.default_voice_id) ?? voices[0];
    voiceSelect.value = preferred ? preferred.id : '__manual';
    $('#voiceHint').textContent = `${voices.length} vozes disponíveis para a chave.`;
  } catch (err) {
    // A chave pode não ter a permissão voices_read: o ID ainda pode ser digitado.
    voiceSelect.replaceChildren(manual);
    $('#voiceHint').textContent = `Não foi possível listar as vozes (${err.message}). Informe o ID.`;
  }
}

function showNarration(n) {
  narration = n;
  $('#voiceResult').hidden = false;
  $('#narrationAudio').src = n.audio_url;
  const facts = [
    ['Duração', fmtSec(n.duration_ms)],
    ['Palavras', fmtInt(n.words.length)],
    n.character_cost != null && ['Créditos', fmtInt(n.character_cost)],
    n.speed !== 1 && ['Velocidade', `${n.speed.toFixed(2).replace('.', ',')}x`],
    n.source === 'example' && ['Origem', 'exemplo salvo (eleven_v4)'],
    n.request_id && ['request-id', n.request_id],
  ].filter(Boolean);
  $('#voiceFacts').replaceChildren(
    ...facts.map(([k, v]) => {
      const span = document.createElement('span');
      span.append(`${k}: `, Object.assign(document.createElement('b'), { textContent: v }));
      return span;
    }),
  );
  if (n.source === 'example') textInput.value = n.text;
  syncVoiceForm();
  // Nova locução: legenda volta ao texto original e o vídeo precisa ser montado de novo.
  originalWords = withSentenceBreaks(n.words);
  setWords(originalWords.map((w) => ({ ...w })));
  resetPreview();
  setStep(2);
}

$('#generate').addEventListener('click', async () => {
  const voiceId = voiceSelect.value === '__manual' ? voiceIdInput.value.trim() : voiceSelect.value;
  const done = await withProgress($('#generate'), $('#voiceStatus'), 'Gerando locução no ElevenLabs', () =>
    api('/api/narrations/', {
      method: 'POST',
      json: {
        text: textInput.value,
        voice_id: voiceId,
        model_id: $('#model').value,
        language_code: $('#language').value,
        speed: Number($('#speed').value),
      },
    }),
  );
  if (!done) return;
  showNarration(done.result);
  setStatus($('#voiceStatus'), `Locução gerada em ${done.seconds.toFixed(1).replace('.', ',')} s.`);
});

$('#useExample').addEventListener('click', async () => {
  const done = await withProgress($('#useExample'), $('#voiceStatus'), 'Carregando exemplo', () =>
    api('/api/narrations/example/', { method: 'POST' }),
  );
  if (!done) return;
  showNarration(done.result);
  setStatus($('#voiceStatus'), 'Exemplo carregado: locução real do eleven_v4, gerada pela poc-elevenlabs.');
});

// =====================================================================
// 2. Vídeo
// =====================================================================
let videoUpload = null;
const videoMode = () => document.querySelector('[name=videoMode]:checked').value;
for (const radio of document.querySelectorAll('[name=videoMode]')) {
  radio.addEventListener('change', () => {
    for (const el of document.querySelectorAll('[data-video-mode]')) el.hidden = el.dataset.videoMode !== videoMode();
  });
}
$('#videoFile').addEventListener('change', (e) => {
  videoUpload = e.target.files[0] ?? null;
  $('#videoName').textContent = videoUpload ? videoUpload.name : 'Nenhum arquivo escolhido';
  $('#videoInfo').textContent = videoUpload ? `${(videoUpload.size / 1e6).toFixed(1).replace('.', ',')} MB` : 'MP4, MOV ou WebM';
});

$('#buildVideo').addEventListener('click', async () => {
  if (!narration) return;
  const body = new FormData();
  body.append('mode', videoMode());
  if (videoMode() === 'upload') {
    if (!videoUpload) return setStatus($('#videoStatus'), 'Escolha um arquivo de vídeo.', true);
    body.append('video', videoUpload, videoUpload.name);
  } else body.append('aspect', $('#aspect').value);
  const done = await withProgress($('#buildVideo'), $('#videoStatus'), 'Montando o vídeo', () =>
    api(`/api/narrations/${narration.id}/video/`, { method: 'POST', body }),
  );
  if (!done) return;
  narration = done.result;
  setStatus($('#videoStatus'), `Vídeo de ${narration.video_width} × ${narration.video_height} pronto em ${done.seconds.toFixed(1).replace('.', ',')} s.`);
  loadPreview(narration.video_url);
  setStep(3);
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// =====================================================================
// 3. Legenda: texto (com timestamps) e estilo
// =====================================================================

// Pacote de fontes inicial (servido de public/fonts). Os nomes são lidos de dentro dos arquivos.
const DEFAULT_PACKAGE = {
  name: 'fontes-da-poc',
  urls: [
    '/fonts/Montserrat-Regular.otf',
    '/fonts/Montserrat-SemiBold.otf',
    '/fonts/Montserrat-Bold.otf',
    '/fonts/Montserrat-ExtraBold.otf',
    '/fonts/Anton-Regular.ttf',
    '/fonts/BebasNeue-Regular.ttf',
  ],
  preferred: 'Montserrat ExtraBold',
};
const faces = new Map(); // rótulo → { family, bold, italic } usados no ASS
const uploadedFonts = []; // reenviadas ao backend na exportação (as padrão já estão lá)

const ANCHOR_X = { 7: 10, 4: 10, 1: 10, 8: 50, 5: 50, 2: 50, 9: 90, 6: 90, 3: 90 };
const ANCHOR_Y = { 7: 10, 8: 10, 9: 10, 4: 50, 5: 50, 6: 50, 1: 80, 2: 80, 3: 80 };
const HEX = /^[0-9a-f]{6}$/i;
const HOLD_MS = 800; // pausas até este tamanho mantêm a legenda anterior na tela

// ---------- palavras com timestamps (fonte de verdade da legenda) ----------
let originalWords = [];
let words = [];
const subtitleText = $('#subtitleText');
const wordRows = $('#wordRows');

function setWords(list, { fromTextarea = false } = {}) {
  words = list;
  if (!fromTextarea) subtitleText.value = wordsToText(words);
  renderWordTable();
  $('#textInfo').textContent = `${fmtInt(words.length)} palavras · ${fmtInt(subtitleText.value.split('\n').filter((l) => l.trim()).length)} linhas`;
  scheduleUpdate();
}

const secInput = (ms, field, i) =>
  `<input type="number" step="0.01" min="0" value="${(ms / 1000).toFixed(2)}" data-i="${i}" data-field="${field}" aria-label="${field === 'start' ? 'Início' : 'Fim'} (s)" />`;
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function renderWordTable() {
  wordRows.innerHTML = words
    .map(
      (w, i) => `<tr data-i="${i}"${w.breakBefore || i === 0 ? ' class="cue-start"' : ''}>
        <td>${i + 1}</td>
        <td><input type="text" value="${escapeHtml(w.text)}" data-i="${i}" data-field="text" aria-label="Palavra" /></td>
        <td>${secInput(w.start, 'start', i)}</td>
        <td>${secInput(w.end, 'end', i)}</td>
        <td><input type="checkbox" data-i="${i}" data-field="breakBefore" ${w.breakBefore ? 'checked' : ''} ${i === 0 ? 'disabled' : ''} aria-label="Nova legenda nesta palavra" /></td>
        <td><button type="button" class="icon-btn" data-play="${i}" aria-label="Tocar a partir desta palavra">▶</button></td>
      </tr>`,
    )
    .join('');
  speakingRow = null;
}

// Edição na tabela: atualiza a palavra e o texto da caixa, sem redesenhar a tabela (o foco continua).
wordRows.addEventListener('input', (e) => {
  e.stopPropagation();
  const el = e.target;
  const w = words[Number(el.dataset.i)];
  if (!w) return;
  if (el.dataset.field === 'text') {
    const t = el.value.trim().replace(/\s+/g, '');
    if (!t) return;
    w.text = t;
  } else if (el.dataset.field === 'breakBefore') {
    w.breakBefore = el.checked;
    el.closest('tr').classList.toggle('cue-start', el.checked);
  } else {
    const ms = Math.round(Number(el.value) * 1000);
    if (!Number.isFinite(ms) || ms < 0) return;
    w[el.dataset.field] = ms;
    if (w.end < w.start) w[el.dataset.field === 'start' ? 'end' : 'start'] = ms;
  }
  subtitleText.value = wordsToText(words);
  scheduleUpdate();
});
wordRows.addEventListener('click', (e) => {
  const i = e.target.dataset?.play;
  if (i == null) return;
  video.currentTime = Math.max(0, words[Number(i)].start / 1000 - 0.15);
  video.play();
});

// Edição livre do texto: realinha com os timestamps depois de uma pausa na digitação.
let realignTimer = 0;
subtitleText.addEventListener('input', (e) => {
  e.stopPropagation();
  clearTimeout(realignTimer);
  realignTimer = setTimeout(() => {
    try {
      setWords(realign(words, subtitleText.value), { fromTextarea: true });
    } catch (err) {
      status(err.message, true);
    }
  }, 350);
});
$('#restore').addEventListener('click', () => setWords(originalWords.map((w) => ({ ...w }))));

// ---------- estado do formulário ----------
function readState() {
  const s = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') {
      if (el.checked) s[el.name] = el.value;
    } else if (el.type === 'checkbox') s[el.name] = el.checked;
    else if (el.type === 'range' || el.type === 'number') s[el.name] = Number(el.value);
    else s[el.name] = el.value;
  }
  s.color = HEX.test(s.colorHex) ? `#${s.colorHex}` : '#FFFFFF';
  return s;
}

function syncUi(s) {
  for (const range of form.querySelectorAll('input[type=range]')) {
    const pct = ((range.value - range.min) / (range.max - range.min)) * 100;
    range.style.setProperty('--fill', `${pct}%`);
    const out = range.closest('.field, .row-field')?.querySelector('output');
    if (!out) continue;
    const v = range.value;
    if (out.dataset.px) out.value = `${v}% — ${Math.round((v / 100) * meta[out.dataset.px])} px`;
    else out.value = v + (out.dataset.unit ?? '');
  }
  $('#hexChip').style.setProperty('--chip', s.color);
}

// ---------- estado → ASS ----------
const norm = (w) => w.toLocaleLowerCase('pt-BR').trim().replace(/^[^\p{L}\p{N}%$]+|[^\p{L}\p{N}%$]+$/gu, '');

function entranceEffects(s) {
  const list = [];
  if (s.fadeIn || s.fadeOut) list.push({ type: 'fade', in: s.fadeIn, out: s.fadeOut });
  if (s.entrance === 'pop') list.push({ type: 'pop', duration: 450, from: 0, peak: 135 });
  if (s.entrance === 'bounce') list.push({ type: 'bounce', duration: 900, from: 0, intensity: 0.35 });
  if (s.entrance === 'rotate') list.push({ type: 'rotate', axis: 'z', from: -45, to: 0, duration: 600 });
  if (s.entrance === 'colorTransition') list.push({ type: 'colorTransition', from: s.hlColor, to: s.color, duration: 900 });
  return list;
}

function highlightProps(s) {
  const style = { color: s.hlColor, scaleX: s.hlScale, scaleY: s.hlScale };
  const effects = {
    none: [],
    pop: [{ type: 'pop', start: 100, duration: 400, peak: s.hlScale * 1.25, scale: s.hlScale }],
    bounce: [{ type: 'bounce', start: 0, duration: 800, from: 0, scale: s.hlScale, intensity: 0.35 }],
    colorTransition: [{ type: 'colorTransition', from: s.color, to: s.hlColor, start: 100, duration: 700 }],
    rotate: [{ type: 'rotate', axis: 'z', from: -20, to: 0, duration: 600 }],
  }[s.hlEffect];
  return { style, effects };
}

/**
 * Palavras → legendas. As quebras manuais (linhas da caixa de texto) sempre valem; dentro de cada
 * linha, a legenda também quebra por número de palavras, caracteres, pausa longa ou fim de frase.
 */
function buildCues(s, eventProps) {
  const hlSet = new Set(s.hlWords.split(',').map(norm).filter(Boolean));
  const hl = highlightProps(s);
  const parts = [];
  let cur = [];
  for (const w of words) {
    if (w.breakBefore && cur.length) {
      parts.push(cur);
      cur = [];
    }
    const item = { text: w.text, start: w.start, end: Math.max(w.end, w.start) };
    cur.push(hlSet.has(norm(w.text)) ? { ...item, style: hl.style, effects: hl.effects } : item);
  }
  if (cur.length) parts.push(cur);

  const events = parts.flatMap((p) => wordsToEvents(p, { maxWords: s.maxWords, maxChars: s.maxChars, ...eventProps }));
  events.forEach((ev, i) => {
    const ws = ev.karaoke.words;
    ev.start = ws[0].start;
    ev.end = Math.max(ws[ws.length - 1].end, ev.start + 100);
    const next = events[i + 1];
    if (next) {
      const nextStart = next.karaoke.words[0].start;
      if (s.hold && nextStart > ev.end && nextStart - ev.end <= HOLD_MS) ev.end = nextStart;
      ev.end = Math.max(ev.start + 100, Math.min(ev.end, nextStart)); // sem sobreposição
    }
  });

  if (s.mode === 'karaoke') return events;
  // Legenda por bloco: as palavras viram trechos de texto (o destaque continua por palavra).
  return events.map(({ karaoke, ...ev }) => ({
    ...ev,
    segments: karaoke.words.flatMap((w, i) => [
      ...(i ? [{ text: ' ' }] : []),
      w.style ? { text: w.text, style: w.style, effects: w.effects } : { text: w.text },
    ]),
  }));
}

let eventStarts = []; // início (ms) de cada legenda, para o botão "Repetir legenda"

function buildAss(s) {
  const doc = new AssDocument({ width: meta.width, height: meta.height, title: 'Locução + legenda' });
  const face = faces.get(s.fontName) ?? { family: s.fontName || 'Montserrat' };
  doc.addStyle('Default', {
    fontName: face.family,
    fontSize: s.fontSize,
    color: s.color,
    opacity: s.opacity,
    bold: face.bold || s.bold,
    italic: face.italic || s.italic,
    underline: s.underline,
    spacing: s.spacing,
    outline: s.outline,
    outlineColor: s.outlineColor,
    outlineOpacity: s.box ? 0.6 : 1,
    shadow: s.shadow,
    shadowColor: s.shadowColor,
    shadowOpacity: s.shadowOpacity,
    borderStyle: s.box ? 'box' : 'outline',
    alignment: Number(s.anchor),
    marginL: 60,
    marginR: 60,
  });
  eventStarts = [];
  if (!s.enabled || !words.length) return doc.toString();

  const pos = { x: (s.posX / 100) * meta.width, y: (s.posY / 100) * meta.height };
  const eventProps = {
    pos,
    origin: s.entrance === 'rotate' ? pos : undefined,
    lineStyle: s.blur ? { blur: s.blur } : undefined,
    effects: entranceEffects(s),
    karaoke: {
      mode: s.kMode,
      baseColor: s.color,
      highlightColor: s.kColor,
      wordEffect: s.kPulse ? { type: 'pulse', peak: 118, duration: 240 } : undefined,
    },
  };
  const events = buildCues(s, eventProps);
  doc.addEvents(events);
  eventStarts = events.map((e) => e.start);
  return doc.toString();
}

// ---------- renderização (JASSUB = libass em WebAssembly) ----------
let current = '';
let renderer = null;
let ready = false;
let pendingFonts = [];
const status = (msg, error = false) => setStatus($('#status'), msg, error);

function update() {
  const s = readState();
  syncUi(s);
  try {
    current = buildAss(s);
    $('#ass').textContent = current;
    if (ready) renderer.renderer.setTrack(current);
    if ($('#status').classList.contains('error')) status('Prévia ao vivo');
  } catch (e) {
    status(e.message, true);
  }
}

let raf = 0;
function scheduleUpdate() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(update);
}
form.addEventListener('input', scheduleUpdate);

// ---------- posição ----------
function setAnchor(n) {
  form.querySelector(`[name=anchor][value="${n}"]`).checked = true;
  form.elements.posX.value = ANCHOR_X[n];
  form.elements.posY.value = ANCHOR_Y[n];
  scheduleUpdate();
}
for (const radio of form.querySelectorAll('[name=anchor]')) radio.addEventListener('change', () => setAnchor(radio.value));

// ---------- cor do texto ----------
const customColor = $('#customColor');
for (const sw of form.querySelectorAll('[name=swatch]')) {
  sw.addEventListener('change', () => {
    if (sw.value === 'custom') customColor.click();
    else form.elements.colorHex.value = sw.value;
    scheduleUpdate();
  });
}
customColor.addEventListener('input', () => {
  form.elements.colorHex.value = customColor.value.slice(1).toUpperCase();
  form.querySelector('[name=swatch][value=custom]').checked = true;
});
form.elements.colorHex.addEventListener('input', (e) => {
  const v = e.target.value.replace(/[^0-9a-f]/gi, '').toUpperCase();
  e.target.value = v;
  const match = form.querySelector(`[name=swatch][value="${v}"]`);
  (match ?? form.querySelector('[name=swatch][value=custom]')).checked = true;
});

// ---------- pacote de fontes (.zip, .ttf, .otf) ----------
const FONT_EXT = /\.(ttf|otf)$/i;
const fmtSize = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

function registerFaces(fonts, preferred) {
  const labels = [];
  for (const font of fonts) {
    const buf = font.data.buffer.slice(font.data.byteOffset, font.data.byteOffset + font.data.byteLength);
    const info = readFontInfo(buf);
    if (!info) throw new Error(`Não foi possível ler o nome da fonte "${font.file}".`);
    faces.set(info.label, info);
    if (!labels.includes(info.label)) labels.push(info.label);
  }
  const select = $('#fontName');
  const previous = select.value;
  select.replaceChildren(...labels.map((n) => new Option(n, n)));
  select.value = [preferred, previous].find((n) => labels.includes(n)) ?? labels.find((n) => /bold/i.test(n)) ?? labels[0];
  return labels;
}

function showPackage({ name, badge, count, exts, bytes, note }) {
  $('#pkgName').textContent = name;
  $('#pkgBadge').textContent = badge;
  $('#pkgInfo').textContent = `${count} arquivo${count > 1 ? 's' : ''} (${exts})${bytes ? ` · ${fmtSize(bytes)}` : ''} · ${note}`;
}

async function addFontsToRenderer(datas) {
  if (ready) await renderer.renderer.addFonts(datas);
  else pendingFonts.push(...datas);
}

$('#fontFile').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  try {
    const fonts = [];
    for (const f of files) {
      const buf = await f.arrayBuffer();
      if (/\.zip$/i.test(f.name)) {
        for (const entry of await unzip(buf)) {
          if (FONT_EXT.test(entry.name) && !entry.name.includes('__MACOSX')) fonts.push({ file: entry.name, data: entry.data });
        }
      } else if (FONT_EXT.test(f.name)) fonts.push({ file: f.name, data: new Uint8Array(buf) });
    }
    if (!fonts.length) throw new Error('Nenhuma fonte .ttf ou .otf encontrada no envio.');
    const names = registerFaces(fonts);
    uploadedFonts.push(...fonts);
    await addFontsToRenderer(fonts.map((f) => f.data));
    const zip = files.find((f) => /\.zip$/i.test(f.name));
    const exts = [...new Set(fonts.map((f) => `.${f.file.split('.').pop().toLowerCase()}`))].join(', ');
    showPackage({
      name: zip ? zip.name : files.length === 1 ? files[0].name : `${files.length} fontes`,
      badge: zip ? 'ZIP' : exts.includes('otf') ? 'OTF' : 'TTF',
      count: fonts.length,
      exts,
      bytes: files.reduce((a, f) => a + f.size, 0),
      note: 'enviado agora',
    });
    update();
    status(`${names.length} estilo${names.length > 1 ? 's' : ''} de fonte carregado${names.length > 1 ? 's' : ''}.`);
  } catch (err) {
    status(err.message, true);
  }
});

// ---------- prévia ----------
function resetPreview() {
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('#previewEmpty').hidden = false;
  $('#burnResult').hidden = true;
  $('#finalVideo').hidden = true;
  setStatus($('#burnStatus'), '');
}

function loadPreview(url) {
  $('#previewEmpty').hidden = true;
  video.src = url;
  if (!renderer) {
    renderer = new JASSUB({ video, subContent: current, fonts: DEFAULT_PACKAGE.urls.map((u) => new URL(u, location.href).href) });
    renderer.ready.then(async () => {
      ready = true;
      if (pendingFonts.length) await renderer.renderer.addFonts(pendingFonts.splice(0));
      renderer.renderer.setTrack(current);
      status(crossOriginIsolated ? 'Prévia ao vivo' : 'Prévia ao vivo (single-thread)');
    });
  }
}

video.addEventListener('loadedmetadata', () => {
  meta.width = video.videoWidth;
  meta.height = video.videoHeight;
  meta.durationMs = Math.round(video.duration * 1000);
  const preview = $('#preview');
  preview.style.setProperty('--ar', `${meta.width} / ${meta.height}`);
  preview.style.setProperty('--ar-num', String(meta.width / meta.height));
  $('#meta').textContent = `Resolução: ${meta.width} × ${meta.height} · ${fmtSec(meta.durationMs)}`;
  update();
});

$('#copy').addEventListener('click', () => navigator.clipboard.writeText(current));
$('#download').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([current], { type: 'text/x-ssa' }));
  a.download = 'legenda.ass';
  a.click();
});

// ---------- barra de reprodução + palavra falada na tabela ----------
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const seek = $('#seek');
$('#play').addEventListener('click', () => (video.paused ? video.play() : video.pause()));
$('#replay').addEventListener('click', () => {
  const now = video.currentTime * 1000;
  const start = eventStarts.filter((t) => t <= now + 50).pop() ?? 0;
  video.currentTime = Math.max(0, start / 1000 - 0.15);
  video.play();
});
// Som da prévia. O vídeo nunca começa mudo; o botão e o volume deixam o estado visível.
const volume = $('#volume');
$('#mute').addEventListener('click', () => {
  video.muted = !video.muted;
  if (!video.muted && video.volume === 0) video.volume = 1;
});
volume.addEventListener('input', (e) => {
  e.stopPropagation(); // não regera a legenda
  video.volume = Number(volume.value);
  video.muted = video.volume === 0;
});

// Diagnóstico: depois de tocar um pouco, confere se o navegador está mesmo decodificando o áudio.
// (webkitAudioDecodedByteCount só existe no Chrome/Edge; mozHasAudio no Firefox.)
let audioChecked = false;
video.addEventListener('loadstart', () => {
  audioChecked = false;
  $('#audioWarn').hidden = true;
});
video.addEventListener('timeupdate', () => {
  if (audioChecked || video.paused || video.currentTime < 1.5) return;
  audioChecked = true;
  const noTrack = video.mozHasAudio === false || video.webkitAudioDecodedByteCount === 0;
  const warn = $('#audioWarn');
  if (noTrack) warn.textContent = 'O navegador não está decodificando o áudio deste vídeo. Confira se o arquivo tem faixa de áudio (monte o vídeo de novo no passo 2).';
  else if (video.muted || video.volume === 0) warn.textContent = 'A prévia está muda: use o botão "Som" ao lado da barra.';
  else return;
  warn.hidden = false;
});

seek.addEventListener('input', (e) => {
  e.stopPropagation();
  video.currentTime = (seek.value / 1000) * (video.duration || 0);
});

let speakingRow = null;
function markSpeaking() {
  const t = video.currentTime * 1000;
  const i = words.findIndex((w) => t >= w.start && t < Math.max(w.end, w.start + 60));
  const row = i >= 0 ? wordRows.children[i] : null;
  if (row === speakingRow) return;
  speakingRow?.classList.remove('speaking');
  row?.classList.add('speaking');
  speakingRow = row;
  if (row && !video.paused) {
    const box = row.closest('.word-table-wrap');
    if (box.offsetParent && (row.offsetTop < box.scrollTop + 24 || row.offsetTop > box.scrollTop + box.clientHeight - 24)) {
      box.scrollTop = row.offsetTop - box.clientHeight / 2;
    }
  }
}

const syncPlayer = () => {
  $('#play').textContent = video.paused ? '▶' : '❚❚';
  $('#play').setAttribute('aria-label', video.paused ? 'Reproduzir' : 'Pausar');
  $('#mute').textContent = video.muted || video.volume === 0 ? 'Som: desligado' : 'Som: ligado';
  volume.value = video.muted ? 0 : video.volume;
  volume.style.setProperty('--fill', `${volume.value * 100}%`);
  if (video.duration) {
    seek.value = Math.round((video.currentTime / video.duration) * 1000);
    seek.style.setProperty('--fill', `${seek.value / 10}%`);
    $('#time').textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`;
  }
  markSpeaking();
};
for (const ev of ['play', 'pause', 'timeupdate', 'seeked', 'loadedmetadata', 'volumechange']) video.addEventListener(ev, syncPlayer);
const loop = () => {
  if (!video.paused) markSpeaking();
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

// =====================================================================
// 4. Exportação: o backend grava o mesmo .ass da prévia no vídeo montado
// =====================================================================
const burnBtn = $('#burn');
const burnResult = $('#burnResult');
burnBtn.addEventListener('click', async () => {
  if (!narration?.video_url) return;
  update();
  if ($('#status').classList.contains('error')) return setStatus($('#burnStatus'), 'Corrija a legenda antes de exportar.', true);
  burnResult.hidden = true;
  const body = new FormData();
  body.append('ass', current);
  for (const f of uploadedFonts) body.append('fonts', new Blob([f.data]), f.file.split('/').pop());
  const done = await withProgress(burnBtn, $('#burnStatus'), 'Gerando vídeo final', () =>
    api(`/api/narrations/${narration.id}/renders/`, { method: 'POST', body }),
  );
  if (!done) return;
  const { url, size } = done.result;
  burnResult.href = `${url}?download=1`;
  burnResult.download = 'video-legendado.mp4';
  burnResult.hidden = false;
  $('#finalVideo').src = url;
  $('#finalVideo').hidden = false;
  setStatus($('#burnStatus'), `Pronto em ${done.seconds.toFixed(1).replace('.', ',')} s · ${fmtSize(size)}`);
  for (const li of document.querySelectorAll('#steps li')) li.classList.add('done');
});

// ---------- início ----------
setStep(1);
syncPlayer();
update();
Promise.all(
  DEFAULT_PACKAGE.urls.map(async (url) => ({ file: url.split('/').pop(), data: new Uint8Array(await (await fetch(url)).arrayBuffer()) })),
).then((fonts) => {
  registerFaces(fonts, DEFAULT_PACKAGE.preferred);
  showPackage({ name: DEFAULT_PACKAGE.name, badge: 'OTF', count: fonts.length, exts: '.otf, .ttf', bytes: fonts.reduce((a, f) => a + f.data.byteLength, 0), note: 'padrão da PoC' });
  update();
});
// Se a página abrir antes do Django estar no ar, tenta de novo até ele responder.
const loading = (text) => new Option(text, '');
async function connect(attempt = 1) {
  for (const id of ['#voice', '#model', '#language']) $(id).replaceChildren(loading('carregando…'));
  $('#generate').disabled = true;
  $('#useExample').disabled = true;
  try {
    await loadConfig();
    $('#useExample').disabled = false;
    if (attempt > 1) setStatus($('#voiceStatus'), 'Backend conectado.');
  } catch (err) {
    setStatus($('#voiceStatus'), `Sem resposta do backend (${err.message}). Tentando de novo… (${attempt})`, true);
    for (const id of ['#voice', '#model', '#language']) $(id).replaceChildren(loading('backend indisponível'));
    setTimeout(() => connect(attempt + 1), 2000);
  }
}
connect();
