// Lê os nomes internos de um arquivo TTF/OTF (tabela "name" do sfnt).
//
// Para o ASS/libass, uma fonte é escolhida por FAMÍLIA + negrito/itálico, como
// no Windows (GDI). Por isso usamos:
//   nameID 1 = família "legada" (ex.: "Montserrat" ou "Montserrat ExtraBold")
//   nameID 2 = variante dentro dela (Regular, Bold, Italic, Bold Italic)
//   nameID 4 = nome completo, só para exibir (ex.: "Montserrat Bold")
// Usar o nome completo no estilo NÃO funciona para variantes Bold/Italic:
// o libass não encontra "Montserrat Bold" e cai numa fonte substituta.

function readNames(buffer) {
  const v = new DataView(buffer);
  const numTables = v.getUint16(4);
  let nameOffset = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3));
    if (tag === 'name') nameOffset = v.getUint32(rec + 8);
  }
  if (nameOffset < 0) return {};
  const count = v.getUint16(nameOffset + 2);
  const strings = nameOffset + v.getUint16(nameOffset + 4);
  const found = {};
  for (let i = 0; i < count; i++) {
    const r = nameOffset + 6 + i * 12;
    const platform = v.getUint16(r);
    const nameId = v.getUint16(r + 6);
    const len = v.getUint16(r + 8);
    const off = strings + v.getUint16(r + 10);
    if (![1, 2, 4, 16, 17].includes(nameId)) continue;
    let s = '';
    if (platform === 3 || platform === 0) {
      for (let j = 0; j < len; j += 2) s += String.fromCharCode(v.getUint16(off + j));
    } else {
      for (let j = 0; j < len; j++) s += String.fromCharCode(v.getUint8(off + j));
    }
    // Prefere Windows (3); usa os demais só se faltar.
    if (platform === 3 || found[nameId] == null) found[nameId] = s;
  }
  return found;
}

/**
 * @returns {{ label: string, family: string, bold: boolean, italic: boolean } | null}
 *   `family`, `bold` e `italic` vão para o estilo ASS; `label` é o que o usuário vê.
 */
export function readFontInfo(buffer) {
  const n = readNames(buffer);
  const family = n[1] ?? n[16];
  if (!family) return null;
  const sub = n[2] ?? 'Regular';
  return {
    label: n[4] ?? `${family} ${sub}`,
    family,
    bold: /bold/i.test(sub),
    italic: /italic|oblique/i.test(sub),
  };
}
