// Efeitos estáticos e animados, expressos como tags de override ASS.
//
// Todos os tempos são em milissegundos RELATIVOS AO INÍCIO DA LEGENDA, que é
// como a tag \t(t1,t2,...) do ASS interpreta o tempo.
import { styleToTags } from './style.js';
import { tagColor } from './color.js';

const r = (n) => Math.round(n);

/** \t(t1,t2[,accel],tags): anima as propriedades de `tags` entre t1 e t2. */
export function transform(t1, t2, tags, accel) {
  return accel != null && accel !== 1
    ? `\\t(${r(t1)},${r(t2)},${accel},${tags})`
    : `\\t(${r(t1)},${r(t2)},${tags})`;
}

const scaleTags = (s) => `\\fscx${r(s)}\\fscy${r(s)}`;

export const effects = {
  /** Destaque estático de palavras: aplica um estilo diferente ao trecho. */
  highlight({ style = { color: '#FFD400' } } = {}) {
    return styleToTags(style);
  },

  /** Fade in / fade out (efeito de linha inteira). */
  fade({ in: fadeIn = 250, out: fadeOut = 250 } = {}) {
    return `\\fad(${r(fadeIn)},${r(fadeOut)})`;
  },

  /** Transição de cor do texto entre `from` e `to`. */
  colorTransition({ from = '#FFFFFF', to = '#FFD400', start = 0, duration = 400 } = {}) {
    return `\\1c${tagColor(from)}${transform(start, start + duration, `\\1c${tagColor(to)}`)}`;
  },

  /** Pop: cresce de `from`% até `peak`% e assenta em `scale`%. */
  pop({ start = 0, duration = 250, from = 0, peak = 120, scale = 100 } = {}) {
    const mid = start + duration * 0.6;
    return (
      scaleTags(from) +
      transform(start, mid, scaleTags(peak)) +
      transform(mid, start + duration, scaleTags(scale))
    );
  },

  /** Bounce: entra pequeno e oscila algumas vezes até estabilizar. */
  bounce({ start = 0, duration = 600, from = 30, scale = 100, intensity = 0.25 } = {}) {
    const k = [1 + intensity, 1 - intensity * 0.6, 1 + intensity * 0.3, 1 - intensity * 0.1, 1];
    const step = duration / k.length;
    let out = scaleTags(from);
    k.forEach((m, i) => {
      out += transform(start + step * i, start + step * (i + 1), scaleTags(scale * m));
    });
    return out;
  },

  /** Rotação animada em um eixo (x, y ou z), de `from` a `to` graus. */
  rotate({ axis = 'z', from = -15, to = 0, start = 0, duration = 400, accel } = {}) {
    const tag = `\\fr${axis}`;
    return `${tag}${from}${transform(start, start + duration, `${tag}${to}`, accel)}`;
  },

  /**
   * Pulso: a escala fica em `scale`%, sobe até `peak`% no instante `start` e
   * volta. Usado no karaokê para "saltar" a palavra no momento em que é falada.
   */
  pulse({ start = 0, duration = 220, peak = 120, scale = 100, setBase = true } = {}) {
    const mid = start + duration / 2;
    // setBase=false: não fixa a escala antes do pulso, para não anular uma
    // animação de entrada da linha (o karaokê já isola cada palavra com \r).
    return (setBase ? scaleTags(scale) : '') + transform(start, mid, scaleTags(peak)) + transform(mid, start + duration, scaleTags(scale));
  },

  /** Rotação estática (inclinação). */
  tilt({ axis = 'z', angle = -8 } = {}) {
    return `\\fr${axis}${angle}`;
  },
};

/** Efeitos que só podem existir uma vez por legenda (afetam a linha toda). */
export const LINE_ONLY_EFFECTS = new Set(['fade']);

/** Converte uma lista [{ type, ...opções }] em tags. */
export function effectsToTags(list = []) {
  return list
    .map((e) => {
      const fn = effects[e.type];
      if (!fn) throw new Error(`Efeito desconhecido: "${e.type}". Disponíveis: ${Object.keys(effects).join(', ')}`);
      return fn(e);
    })
    .join('');
}
