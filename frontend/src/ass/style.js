// Estilos ASS: propriedades "amigáveis" → linha de estilo e tags de override.
import { styleColor, tagColor, tagAlpha } from './color.js';

/**
 * Pontos de ancoragem do ASS (\an). Seguem o teclado numérico:
 *   7 8 9   topo
 *   4 5 6   meio
 *   1 2 3   base
 */
export const ANCHORS = {
  'top-left': 7, 'top-center': 8, 'top-right': 9,
  'middle-left': 4, center: 5, 'middle-right': 6,
  'bottom-left': 1, 'bottom-center': 2, 'bottom-right': 3,
};

export function anchorToNumber(anchor) {
  if (anchor == null) return undefined;
  if (typeof anchor === 'number') {
    if (anchor < 1 || anchor > 9) throw new Error(`Âncora inválida: ${anchor} (use 1..9)`);
    return anchor;
  }
  const n = ANCHORS[anchor];
  if (!n) throw new Error(`Âncora inválida: "${anchor}". Opções: ${Object.keys(ANCHORS).join(', ')}`);
  return n;
}

/** Valores padrão de um estilo. Cores em #RRGGBB, opacidades em 0..1. */
export const DEFAULT_STYLE = {
  fontName: 'Liberation Sans',
  fontSize: 64,
  color: '#FFFFFF', // cor principal do texto (PrimaryColour)
  opacity: 1,
  secondaryColor: '#808080', // usada no karaokê antes da palavra ser destacada
  secondaryOpacity: 1,
  outlineColor: '#000000',
  outlineOpacity: 1,
  shadowColor: '#000000',
  shadowOpacity: 0.5,
  bold: false,
  italic: false,
  underline: false,
  strikeout: false,
  scaleX: 100,
  scaleY: 100,
  spacing: 0, // espaçamento extra entre caracteres, em pixels
  angle: 0,
  borderStyle: 'outline', // 'outline' (contorno + sombra) ou 'box' (caixa opaca)
  outline: 3, // espessura do contorno
  shadow: 2, // distância da sombra
  alignment: 'bottom-center',
  marginL: 40,
  marginR: 40,
  marginV: 80,
};

const STYLE_FORMAT = [
  'Name', 'Fontname', 'Fontsize', 'PrimaryColour', 'SecondaryColour', 'OutlineColour', 'BackColour',
  'Bold', 'Italic', 'Underline', 'StrikeOut', 'ScaleX', 'ScaleY', 'Spacing', 'Angle',
  'BorderStyle', 'Outline', 'Shadow', 'Alignment', 'MarginL', 'MarginR', 'MarginV', 'Encoding',
];

export const STYLE_FORMAT_LINE = `Format: ${STYLE_FORMAT.join(', ')}`;

const flag = (v) => (v ? -1 : 0);
const num = (v) => Number(Number(v).toFixed(2));

/** Gera a linha "Style: ..." da seção [V4+ Styles]. */
export function styleLine(name, props = {}) {
  const s = { ...DEFAULT_STYLE, ...props };
  // Na BorderStyle 3 (caixa), a cor da caixa vem de OutlineColour e a sombra de BackColour.
  const values = [
    name,
    s.fontName,
    num(s.fontSize),
    styleColor(s.color, s.opacity),
    styleColor(s.secondaryColor, s.secondaryOpacity),
    styleColor(s.outlineColor, s.outlineOpacity),
    styleColor(s.shadowColor, s.shadowOpacity),
    flag(s.bold),
    flag(s.italic),
    flag(s.underline),
    flag(s.strikeout),
    num(s.scaleX),
    num(s.scaleY),
    num(s.spacing),
    num(s.angle),
    s.borderStyle === 'box' ? 3 : 1,
    num(s.outline),
    num(s.shadow),
    anchorToNumber(s.alignment),
    Math.round(s.marginL),
    Math.round(s.marginR),
    Math.round(s.marginV),
    1,
  ];
  if (String(name).includes(',') || String(s.fontName).includes(',')) {
    throw new Error('Nome de estilo e de fonte não podem conter vírgula no ASS.');
  }
  return `Style: ${values.join(',')}`;
}

/**
 * Converte um subconjunto de propriedades de estilo em tags de override,
 * usadas para estilizar trechos (palavras) dentro de uma mesma legenda.
 * Ex.: { fontSize: 72, color: '#FFFF00' } → "\fs72\1c&H00FFFF&"
 */
export function styleToTags(p = {}) {
  const t = [];
  if (p.fontName != null) t.push(`\\fn${p.fontName}`);
  if (p.fontSize != null) t.push(`\\fs${num(p.fontSize)}`);
  if (p.color != null) t.push(`\\1c${tagColor(p.color)}`);
  if (p.opacity != null) t.push(`\\1a${tagAlpha(p.opacity)}`);
  if (p.secondaryColor != null) t.push(`\\2c${tagColor(p.secondaryColor)}`);
  if (p.outlineColor != null) t.push(`\\3c${tagColor(p.outlineColor)}`);
  if (p.outlineOpacity != null) t.push(`\\3a${tagAlpha(p.outlineOpacity)}`);
  if (p.shadowColor != null) t.push(`\\4c${tagColor(p.shadowColor)}`);
  if (p.shadowOpacity != null) t.push(`\\4a${tagAlpha(p.shadowOpacity)}`);
  if (p.bold != null) t.push(`\\b${p.bold ? 1 : 0}`);
  if (p.italic != null) t.push(`\\i${p.italic ? 1 : 0}`);
  if (p.underline != null) t.push(`\\u${p.underline ? 1 : 0}`);
  if (p.strikeout != null) t.push(`\\s${p.strikeout ? 1 : 0}`);
  if (p.outline != null) t.push(`\\bord${num(p.outline)}`);
  if (p.shadow != null) t.push(`\\shad${num(p.shadow)}`);
  if (p.blur != null) t.push(`\\blur${num(p.blur)}`);
  if (p.scaleX != null) t.push(`\\fscx${num(p.scaleX)}`);
  if (p.scaleY != null) t.push(`\\fscy${num(p.scaleY)}`);
  if (p.spacing != null) t.push(`\\fsp${num(p.spacing)}`);
  if (p.rotateX != null) t.push(`\\frx${num(p.rotateX)}`);
  if (p.rotateY != null) t.push(`\\fry${num(p.rotateY)}`);
  if (p.rotateZ != null) t.push(`\\frz${num(p.rotateZ)}`);
  return t.join('');
}
