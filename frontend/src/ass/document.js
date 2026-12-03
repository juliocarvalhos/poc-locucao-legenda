// Geração programática de um arquivo .ass completo.
import { styleLine, styleToTags, anchorToNumber, STYLE_FORMAT_LINE } from './style.js';
import { effectsToTags, effects as fx, LINE_ONLY_EFFECTS } from './effects.js';
import { tagColor } from './color.js';

/** ms → "H:MM:SS.cc" (o ASS trabalha com centésimos de segundo). */
export function formatTime(ms) {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** "H:MM:SS.cc" → ms */
export function parseTime(str) {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(String(str).trim());
  if (!m) throw new Error(`Tempo inválido: "${str}"`);
  const frac = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + frac;
}

const toMs = (t) => (typeof t === 'number' ? t : parseTime(t));

/**
 * Escapa texto livre para o ASS: chaves abririam um bloco de tags, então
 * viram parênteses; quebras de linha viram \N.
 */
export function escapeText(text) {
  return String(text).replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r?\n/g, '\\N');
}

/**
 * Tags de linha (aparecem uma vez no início do texto): âncora, posição
 * absoluta, movimento, origem de rotação e fade.
 */
function lineLevelTags(ev) {
  const t = [];
  if (ev.anchor != null) t.push(`\\an${anchorToNumber(ev.anchor)}`);
  if (ev.move) {
    const { from, to, start, end } = ev.move;
    const times = start != null && end != null ? `,${Math.round(start)},${Math.round(end)}` : '';
    t.push(`\\move(${Math.round(from.x)},${Math.round(from.y)},${Math.round(to.x)},${Math.round(to.y)}${times})`);
  } else if (ev.pos) {
    t.push(`\\pos(${Math.round(ev.pos.x)},${Math.round(ev.pos.y)})`);
  }
  if (ev.origin) t.push(`\\org(${Math.round(ev.origin.x)},${Math.round(ev.origin.y)})`);
  const lineOnly = (ev.effects ?? []).filter((e) => LINE_ONLY_EFFECTS.has(e.type));
  t.push(effectsToTags(lineOnly));
  return t.join('');
}

/** Tags que valem para o texto inteiro e precisam ser reaplicadas após um \r. */
function lineStyleTags(ev) {
  const perRun = (ev.effects ?? []).filter((e) => !LINE_ONLY_EFFECTS.has(e.type));
  return styleToTags(ev.lineStyle) + effectsToTags(perRun);
}

const block = (tags) => (tags ? `{${tags}}` : '');

function buildSegments(ev, segments) {
  const head = lineLevelTags(ev);
  const base = lineStyleTags(ev);
  const styled = segments.some((s) => s.style || s.effects?.length);
  if (!styled) return block(head + base) + segments.map((s) => escapeText(s.text)).join('');

  // Cada trecho começa com \r (volta ao estilo da linha) + tags da linha +
  // tags do próprio trecho. Assim o estilo de uma palavra não "vaza" para as
  // seguintes e animações da linha continuam sincronizadas (o tempo do \t é
  // sempre relativo ao início da legenda).
  return segments
    .map((s, i) => {
      const own = styleToTags(s.style) + effectsToTags(s.effects);
      const tags = (i === 0 ? head : '\\r') + base + own;
      return block(tags) + escapeText(s.text);
    })
    .join('');
}

// Efeito por palavra relativo à escala da própria palavra: o pulso de uma
// palavra destacada a 125% sobe a partir de 125%, e não volta para 100%.
function wordEffectFor(effect, scale, start) {
  const out = { ...effect, scale, start, setBase: false };
  if (effect.type === 'pulse') out.peak = ((effect.peak ?? 120) * scale) / 100;
  return out;
}

function buildKaraoke(ev, start) {
  const {
    words,
    mode = 'fill', // fill (\kf, preenchimento progressivo) | instant (\k) | outline (\ko)
    highlightColor = '#FFD400',
    baseColor = '#FFFFFF',
    wordEffect, // ex.: { type: 'pulse', peak: 125, duration: 240 }
    wordStyle, // estilo aplicado a todas as palavras (opcional)
    outlineWidth = 4, // espessura do contorno no modo outline (\ko)
  } = ev.karaoke;
  const kTag = { fill: 'kf', instant: 'k', outline: 'ko' }[mode];
  if (!kTag) throw new Error(`Modo de karaokê inválido: "${mode}" (use fill, instant ou outline)`);

  // No karaokê do ASS, SecondaryColour é a cor ANTES do destaque e
  // PrimaryColour é a cor DEPOIS. No modo \ko quem muda é o contorno, que só
  // aparece quando a palavra é falada: garantimos espessura e cor para ele.
  const kColors =
    `\\1c${tagColor(highlightColor)}\\2c${tagColor(baseColor)}` +
    (mode === 'outline' ? `\\bord${outlineWidth}\\3c${tagColor(highlightColor)}\\1c${tagColor(baseColor)}` : '');
  // Tags da linha, reaplicadas no início de cada palavra depois de um \r. O \r
  // impede que o estilo de uma palavra (cor/escala do destaque, pulso) vaze
  // para as seguintes; animações da linha continuam sincronizadas porque o
  // tempo de \t é sempre relativo ao início da legenda.
  const base = lineStyleTags(ev) + kColors;
  let text = block(lineLevelTags(ev) + base);

  // Durações em centésimos calculadas de forma cumulativa, para não acumular
  // erro de arredondamento ao longo da frase.
  const cs = (ms) => Math.round((ms - start) / 10);
  let cursor = 0;
  words.forEach((w, i) => {
    const ws = cs(toMs(w.start));
    const we = cs(toMs(w.end));
    if (ws > cursor) text += `{\\k${ws - cursor}}`; // pausa entre palavras
    const offset = toMs(w.start) - start; // início da palavra, relativo à legenda
    const style = { ...wordStyle, ...w.style };
    const own =
      styleToTags(style) +
      // efeitos da palavra (ex.: pop do destaque) disparam quando ela é falada
      effectsToTags((w.effects ?? []).map((e) => ({ ...e, start: (e.start ?? 0) + offset }))) +
      (wordEffect ? fx[wordEffect.type](wordEffectFor(wordEffect, style.scaleX ?? 100, offset)) : '');
    text += `{${i === 0 ? '' : '\\r' + base}\\${kTag}${Math.max(0, we - Math.max(ws, cursor))}${own}}${escapeText(w.text)}`;
    if (i < words.length - 1) text += ' ';
    cursor = Math.max(we, ws);
  });
  return text;
}

export class AssDocument {
  /**
   * @param {object} o
   * @param {number} o.width  largura de referência (PlayResX), use a do vídeo
   * @param {number} o.height altura de referência (PlayResY)
   */
  constructor({ width = 1920, height = 1080, title = 'PoC legendas', wrapStyle = 0 } = {}) {
    this.width = width;
    this.height = height;
    this.title = title;
    this.wrapStyle = wrapStyle;
    this.styles = new Map();
    this.events = [];
  }

  addStyle(name, props = {}) {
    this.styles.set(name, props);
    return this;
  }

  /**
   * Adiciona uma legenda. Forneça UM de: `text` (string), `segments`
   * ([{ text, style?, effects? }]) ou `karaoke` ({ words: [{ text, start, end }] }).
   */
  addEvent(ev) {
    this.events.push(ev);
    return this;
  }

  addEvents(list) {
    list.forEach((e) => this.addEvent(e));
    return this;
  }

  dialogueText(ev) {
    if (ev.raw != null) return ev.raw; // ASS cru, sem processamento
    if (ev.karaoke) {
      const start = ev.start != null ? toMs(ev.start) : toMs(ev.karaoke.words[0].start);
      return buildKaraoke(ev, start);
    }
    const segments = ev.segments ?? [{ text: ev.text ?? '' }];
    return buildSegments(ev, segments);
  }

  dialogueLine(ev) {
    let start = ev.start != null ? toMs(ev.start) : undefined;
    let end = ev.end != null ? toMs(ev.end) : undefined;
    if (ev.karaoke) {
      const w = ev.karaoke.words;
      start ??= toMs(w[0].start);
      end ??= toMs(w[w.length - 1].end);
    }
    if (start == null || end == null) throw new Error('Toda legenda precisa de start e end.');
    if (end <= start) throw new Error(`Legenda com end (${end}) <= start (${start}).`);
    const style = ev.style ?? 'Default';
    if (!this.styles.has(style)) throw new Error(`Estilo "${style}" não foi definido.`);
    return [
      `Dialogue: ${ev.layer ?? 0}`,
      formatTime(start),
      formatTime(end),
      style,
      ev.name ?? '',
      ev.marginL ?? 0,
      ev.marginR ?? 0,
      ev.marginV ?? 0,
      '',
      this.dialogueText({ ...ev, start }),
    ].join(',');
  }

  toString() {
    if (!this.styles.has('Default')) this.addStyle('Default', {});
    const lines = [
      '[Script Info]',
      '; Gerado por poc-legendas (CTV-129)',
      `Title: ${this.title}`,
      'ScriptType: v4.00+',
      `WrapStyle: ${this.wrapStyle}`,
      'ScaledBorderAndShadow: yes',
      'YCbCr Matrix: None',
      `PlayResX: ${this.width}`,
      `PlayResY: ${this.height}`,
      '',
      '[V4+ Styles]',
      STYLE_FORMAT_LINE,
      ...[...this.styles].map(([name, props]) => styleLine(name, props)),
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      ...this.events.map((ev) => this.dialogueLine(ev)),
      '',
    ];
    return lines.join('\n');
  }
}
