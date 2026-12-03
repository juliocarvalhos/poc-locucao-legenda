// Importa timestamps por palavra das respostas do ElevenLabs (e de listas
// genéricas) para o formato da PoC: [{ text, start, end }] em milissegundos.
//
// Formatos aceitos:
//  1. Lista de palavras: [{ text, start, end }] em segundos ou ms
//     (ex.: os *_words.json da poc-elevenlabs).
//  2. Resposta de TTS "with-timestamps": { alignment: { characters,
//     character_start_times_seconds, character_end_times_seconds } }, também
//     embrulhada como { response: {...} } (ex.: flow_*_blocks/block_NN.json).
//  3. Resposta de STT (Scribe): { words: [{ text, start, end, type }] }.

const isWordList = (v) => Array.isArray(v) && v.every((w) => w && typeof w.text === 'string' && w.start != null && w.end != null);

/**
 * Caracteres → palavras, removendo audio tags como "[whispers]" (mesma regra
 * do json_to_srt.py da poc-elevenlabs). Retorna tempos em ms.
 */
export function wordsFromAlignment(alignment, { offsetMs = 0 } = {}) {
  const chars = alignment.characters;
  const starts = alignment.character_start_times_seconds;
  const ends = alignment.character_end_times_seconds;
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) {
    throw new Error('Alinhamento inválido: esperado characters + character_start/end_times_seconds.');
  }
  const words = [];
  let cur = '';
  let start = null;
  let end = null;
  let depth = 0;
  const flush = () => {
    if (cur) words.push({ text: cur, start: Math.round(start * 1000) + offsetMs, end: Math.round(end * 1000) + offsetMs });
    cur = '';
    start = null;
  };
  chars.forEach((c, i) => {
    if (c === '[') return void depth++;
    if (depth) {
      if (c === ']') depth--;
      return;
    }
    if (/\s/.test(c)) return flush();
    if (start == null) start = starts[i];
    cur += c;
    end = ends[i];
  });
  flush();
  return words;
}

/**
 * Detecta a unidade de uma lista de palavras: tempos fracionários só podem
 * ser segundos (as saídas do ElevenLabs são sempre em segundos com decimais).
 */
function toMs(list, unit) {
  const seconds = unit === 's' || (unit === 'auto' && list.some((w) => !Number.isInteger(Number(w.start)) || !Number.isInteger(Number(w.end))));
  const k = seconds ? 1000 : 1;
  return list.map((w) => ({ text: String(w.text).trim(), start: Math.round(w.start * k), end: Math.round(w.end * k) }));
}

/**
 * Converte qualquer formato suportado em [{ text, start, end }] (ms).
 * @param {string|object|Array} input  JSON (texto) ou objeto já parseado
 * @param {object} o
 * @param {'auto'|'s'|'ms'} [o.unit='auto']  unidade de listas de palavras
 * @param {boolean} [o.normalized=false]     usa normalized_alignment em vez de alignment
 * @param {number} [o.offsetMs=0]            deslocamento somado a todos os tempos
 */
export function parseWordTimings(input, { unit = 'auto', normalized = false, offsetMs = 0 } = {}) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  const shift = (ws) => (offsetMs ? ws.map((w) => ({ ...w, start: w.start + offsetMs, end: w.end + offsetMs })) : ws);
  const clean = (ws) => shift(ws.filter((w) => w.text && !/^\[.*\]$/.test(w.text))); // remove audio tags soltas

  if (isWordList(data)) return clean(toMs(data, unit));
  if (data && typeof data === 'object') {
    if (data.response) return parseWordTimings(data.response, { unit, normalized, offsetMs });
    if (data.characters && data.character_start_times_seconds) return wordsFromAlignment(data, { offsetMs });
    const alignment = normalized ? data.normalized_alignment ?? data.alignment : data.alignment ?? data.normalized_alignment;
    if (alignment) return wordsFromAlignment(alignment, { offsetMs });
    if (Array.isArray(data.words)) {
      // STT (Scribe): mantém só palavras; espaços e eventos de áudio são descartados
      const words = data.words.filter((w) => !w.type || w.type === 'word');
      return clean(toMs(words, 's'));
    }
    if (Array.isArray(data.blocks)) {
      throw new Error('Este é o resumo do fluxo (blocks). Use o arquivo *_words.json ao lado dele, ou o JSON de um bloco (flow_*_blocks/block_NN.json).');
    }
  }
  throw new Error('Formato de timestamps não reconhecido. Esperado: lista [{text,start,end}], resposta com "alignment" ou STT com "words".');
}
