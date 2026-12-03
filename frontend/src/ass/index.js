// API pública da biblioteca. Funciona no Node e no navegador (sem dependências).
export { AssDocument, formatTime, parseTime, escapeText } from './document.js';
export { DEFAULT_STYLE, ANCHORS, anchorToNumber, styleLine, styleToTags } from './style.js';
export { effects, effectsToTags, transform } from './effects.js';
export { styleColor, tagColor, tagAlpha, opacityToAlphaHex } from './color.js';
export { textToEvents, wordsToEvents, estimateWordTimings } from './timing.js';
export { parseWordTimings, wordsFromAlignment } from './elevenlabs.js';
