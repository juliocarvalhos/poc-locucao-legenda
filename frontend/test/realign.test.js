import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realign, wordsToText, parseLines, withSentenceBreaks } from '../web/realign.js';

const W = (text, start, end) => ({ text, start, end });
const words = [
  W('Em', 0, 100), W('mil', 120, 300), W('setecentos', 320, 800), W('e', 820, 860), W('vinte', 880, 1100),
  W('o', 1300, 1350), W('café', 1400, 1800), W('chegou.', 1850, 2300),
];

test('texto igual mantém todos os tempos', () => {
  const out = realign(words, wordsToText(words));
  assert.deepEqual(out.map(({ text, start, end }) => ({ text, start, end })), words);
});

test('troca de caixa e pontuação mantém o tempo', () => {
  const out = realign(words, 'em mil setecentos e vinte O Café chegou!');
  assert.equal(out[6].text, 'Café');
  assert.deepEqual([out[6].start, out[6].end], [1400, 1800]);
  assert.equal(out[7].text, 'chegou!');
});

test('trecho substituído herda o intervalo das palavras antigas', () => {
  const out = realign(words, 'Em 1720 o café chegou.');
  assert.deepEqual(out[1], { text: '1720', breakBefore: false, start: 120, end: 1100 });
  assert.deepEqual([out[2].start, out[4].end], [1300, 2300]);
});

test('palavra inserida ocupa a pausa entre as vizinhas', () => {
  const out = realign(words, 'Em mil setecentos e vinte, aqui, o café chegou.');
  const aqui = out.find((w) => w.text === 'aqui,');
  assert.deepEqual([aqui.start, aqui.end], [1100, 1300]);
});

test('palavra removida some e as outras não mudam', () => {
  const out = realign(words, 'Em mil setecentos e vinte café chegou.');
  assert.equal(out.length, 7);
  assert.deepEqual([out[5].start, out[5].end], [1400, 1800]);
});

test('cada linha força uma nova legenda', () => {
  const out = realign(words, 'Em mil setecentos e vinte\no café chegou.');
  assert.deepEqual(out.map((w) => w.breakBefore), [false, false, false, false, false, true, false, false]);
  assert.equal(wordsToText(out), 'Em mil setecentos e vinte\no café chegou.');
});

test('inserção sem pausa divide o tempo da palavra anterior', () => {
  const out = realign([W('a', 0, 400), W('b', 400, 800)], 'a novo b');
  assert.deepEqual(out.map((w) => [w.start, w.end]), [[0, 200], [200, 400], [400, 800]]);
});

test('linhas vazias e espaços extras são ignorados', () => {
  assert.deepEqual(parseLines('  a  b \n\n c ').map((t) => t.text), ['a', 'b', 'c']);
  assert.deepEqual(realign(words, '   '), []);
});

test('quebra inicial nas frases', () => {
  const out = withSentenceBreaks([W('Oi.', 0, 1), W('Tudo', 2, 3), W('bem?', 4, 5), W('Sim', 6, 7)]);
  assert.equal(wordsToText(out), 'Oi.\nTudo bem?\nSim');
});
