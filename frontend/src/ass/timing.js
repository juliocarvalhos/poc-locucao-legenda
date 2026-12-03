// Conversão de texto corrido em legendas temporizadas.

const SENTENCE_END = /[.!?…]$/;

/**
 * Quebra um texto em blocos curtos (estilo redes sociais) e distribui o tempo
 * proporcionalmente ao número de caracteres de cada bloco.
 *
 * @param {string} text
 * @param {object} o
 * @param {number} [o.start=0]       início da primeira legenda (ms)
 * @param {number} [o.end]           fim da última legenda (ms); se omitido usa msPerChar
 * @param {number} [o.maxChars=28]   máximo de caracteres por legenda
 * @param {number} [o.msPerChar=65]  velocidade de leitura quando `end` não é dado
 * @param {number} [o.minDuration=700]
 * @returns {{start:number,end:number,text:string}[]}
 */
export function textToEvents(text, { start = 0, end, maxChars = 28, msPerChar = 65, minDuration = 700 } = {}) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  let cur = [];
  for (const w of words) {
    const candidate = [...cur, w].join(' ');
    if (cur.length && candidate.length > maxChars) {
      chunks.push(cur.join(' '));
      cur = [];
    }
    cur.push(w);
    if (SENTENCE_END.test(w)) {
      chunks.push(cur.join(' '));
      cur = [];
    }
  }
  if (cur.length) chunks.push(cur.join(' '));

  const weights = chunks.map((c) => Math.max(c.length * msPerChar, minDuration));
  const total = weights.reduce((a, b) => a + b, 0);
  const scale = end != null ? (end - start) / total : 1;
  let t = start;
  return chunks.map((c, i) => {
    const d = weights[i] * scale;
    const ev = { start: Math.round(t), end: Math.round(t + d), text: c };
    t += d;
    return ev;
  });
}

/**
 * Gera timestamps por palavra a partir do texto, quando não houver os
 * timestamps reais da locução (ex.: saída de um STT como o Whisper).
 * Útil apenas para demonstração.
 */
export function estimateWordTimings(text, { start = 0, end, msPerChar = 65, pauseAfterSentence = 250 } = {}) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const raw = words.map((w) => ({ w, d: Math.max(180, w.length * msPerChar), p: SENTENCE_END.test(w) ? pauseAfterSentence : 0 }));
  const total = raw.reduce((a, x) => a + x.d + x.p, 0);
  const scale = end != null ? (end - start) / total : 1;
  let t = start;
  return raw.map(({ w, d, p }) => {
    const item = { text: w, start: Math.round(t), end: Math.round(t + d * scale) };
    t += (d + p) * scale;
    return item;
  });
}

/**
 * Agrupa palavras com timestamps em legendas de karaokê.
 * Uma nova legenda começa quando atinge `maxWords`/`maxChars`, quando há uma
 * pausa maior que `maxGap` ms ou ao fim de uma frase.
 *
 * @param {{text:string,start:number,end:number}[]} words
 * @param {object} o  demais opções (`karaoke`, `anchor`, `effects`...) são repassadas para cada legenda
 */
export function wordsToEvents(words, { maxWords = 4, maxChars = 24, maxGap = 700, karaoke = {}, ...eventProps } = {}) {
  const groups = [];
  let cur = [];
  const len = (g) => g.map((w) => w.text).join(' ').length;
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const breakHere =
      cur.length &&
      (cur.length >= maxWords || len([...cur, w]) > maxChars || w.start - prev.end > maxGap || SENTENCE_END.test(prev.text));
    if (breakHere) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);
  return groups.map((g) => ({ ...eventProps, karaoke: { ...karaoke, words: g } }));
}
