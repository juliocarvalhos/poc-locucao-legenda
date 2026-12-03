// Edição do texto da legenda sem perder a sincronia com a locução.
//
// O texto editado é comparado palavra a palavra com as palavras que têm timestamps (LCS, ignorando caixa e
// pontuação nas pontas). Palavras que continuam iguais mantêm o tempo original; trechos trocados
// ("mil setecentos e vinte e sete" → "1727") herdam o intervalo das palavras que substituíram, dividido
// pelo tamanho de cada palavra nova; palavras inseridas ocupam a pausa entre as vizinhas.
//
// Cada linha do texto é uma legenda: a primeira palavra de cada linha recebe `breakBefore`.

const SENTENCE_END = /[.!?…]$/;
const MIN_WORD_MS = 80;

/** Chave de comparação: "Imperdível!" e "imperdível" são a mesma palavra. */
export const wordKey = (w) =>
  String(w).toLocaleLowerCase('pt-BR').replace(/^[^\p{L}\p{N}%$]+|[^\p{L}\p{N}%$]+$/gu, '');

/** Texto da caixa → [{ text, breakBefore }] */
export function parseLines(text) {
  const tokens = [];
  for (const line of String(text).split('\n')) {
    line
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .forEach((t, i) => tokens.push({ text: t, breakBefore: i === 0 && tokens.length > 0 }));
  }
  return tokens;
}

/** Palavras → texto da caixa (uma legenda forçada por linha). */
export function wordsToText(words) {
  return words.map((w, i) => (i === 0 ? '' : w.breakBefore ? '\n' : ' ') + w.text).join('');
}

/** Quebra de linha depois de cada fim de frase: o ponto de partida da edição. */
export function withSentenceBreaks(words) {
  return words.map((w, i) => ({ text: w.text, start: w.start, end: w.end, breakBefore: i > 0 && SENTENCE_END.test(words[i - 1].text) }));
}

/** Pares [i, j] de palavras iguais (maior subsequência comum). */
function lcsPairs(a, b) {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] = a[i] === b[j] ? dp[(i + 1) * width + j + 1] + 1 : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Divide [start, end] entre as palavras, proporcionalmente ao número de caracteres. */
function distribute(tokens, start, end) {
  const weights = tokens.map((t) => Math.max(1, wordKey(t.text).length || t.text.length));
  const total = weights.reduce((x, y) => x + y, 0);
  let t = start;
  return tokens.map((tok, k) => {
    const d = ((end - start) * weights[k]) / total;
    const w = { ...tok, start: Math.round(t), end: Math.round(t + d) };
    t += d;
    return w;
  });
}

/**
 * @param {{text:string,start:number,end:number}[]} oldWords  palavras com timestamps (ms)
 * @param {string} text  texto editado (uma legenda forçada por linha)
 * @returns {{text:string,start:number,end:number,breakBefore:boolean}[]}
 */
export function realign(oldWords, text) {
  const tokens = parseLines(text);
  if (!tokens.length) return [];
  if (!oldWords.length) throw new Error('Não há palavras com tempo para alinhar.');
  const pairs = lcsPairs(oldWords.map((w) => wordKey(w.text)), tokens.map((t) => wordKey(t.text)));
  pairs.push([oldWords.length, tokens.length]); // sentinela: fecha o último trecho

  const out = [];
  let i0 = 0;
  let j0 = 0;
  for (const [i1, j1] of pairs) {
    const inserted = tokens.slice(j0, j1);
    if (inserted.length) {
      let start;
      let end;
      if (i1 > i0) {
        // trecho substituído: herda o intervalo das palavras antigas
        start = oldWords[i0].start;
        end = oldWords[i1 - 1].end;
      } else {
        // inserção pura: ocupa a pausa entre a palavra anterior e a seguinte
        const prev = out[out.length - 1];
        start = prev ? prev.end : 0;
        end = i1 < oldWords.length ? oldWords[i1].start : start + MIN_WORD_MS * inserted.length;
        if (end - start < MIN_WORD_MS * inserted.length && prev) {
          // pausa curta demais: divide o tempo da palavra anterior com as novas
          const mid = Math.round((prev.start + prev.end) / 2);
          prev.end = mid;
          start = mid;
          end = Math.max(end, start + MIN_WORD_MS);
        }
      }
      out.push(...distribute(inserted, start, Math.max(end, start + 1)));
    }
    if (i1 < oldWords.length) out.push({ ...tokens[j1], start: oldWords[i1].start, end: oldWords[i1].end });
    i0 = i1 + 1;
    j0 = j1 + 1;
  }
  return out;
}
