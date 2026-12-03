// Conversões de cor/opacidade para o formato ASS.
//
// No ASS as cores são escritas em ordem BGR (azul, verde, vermelho) e o canal
// alfa é invertido: 00 = opaco, FF = totalmente transparente.

function parseHex(hex) {
  const clean = String(hex).trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Cor inválida: "${hex}". Use o formato #RRGGBB ou #RGB.`);
  }
  return {
    r: full.slice(0, 2).toUpperCase(),
    g: full.slice(2, 4).toUpperCase(),
    b: full.slice(4, 6).toUpperCase(),
  };
}

/** Opacidade 0..1 → alfa ASS em hexadecimal (00 opaco, FF transparente). */
export function opacityToAlphaHex(opacity = 1) {
  const o = Math.min(1, Math.max(0, Number(opacity)));
  return Math.round((1 - o) * 255).toString(16).padStart(2, '0').toUpperCase();
}

/** Cor para campos da seção [V4+ Styles]: &HAABBGGRR */
export function styleColor(hex, opacity = 1) {
  const { r, g, b } = parseHex(hex);
  return `&H${opacityToAlphaHex(opacity)}${b}${g}${r}`;
}

/** Cor para tags de override (\c, \3c, \4c...): &HBBGGRR& */
export function tagColor(hex) {
  const { r, g, b } = parseHex(hex);
  return `&H${b}${g}${r}&`;
}

/** Alfa para tags de override (\alpha, \1a, \3a...): &HAA& */
export function tagAlpha(opacity = 1) {
  return `&H${opacityToAlphaHex(opacity)}&`;
}
