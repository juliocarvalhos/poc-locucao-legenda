"""
Timestamps por caractere do ElevenLabs -> palavras com início e fim em milissegundos.

Mesma regra da poc-elevenlabs (subtitles.words_from_alignment): os audio tags ("[whispers]") são
descartados, porque não são falados e não devem aparecer na legenda.
"""

import re

TAG_PATTERN = re.compile(r'\[[^\[\]]*\]')


def strip_tags(text):
    """Remove os audio tags e normaliza os espaços."""
    return ' '.join(TAG_PATTERN.sub(' ', text).split())


def has_tags(text):
    return bool(TAG_PATTERN.search(text))


def words_from_alignment(alignment):
    """
    Agrupa os caracteres em palavras. Devolve [{'text', 'start', 'end'}] com tempos em ms.
    """
    characters = alignment['characters']
    starts = alignment['character_start_times_seconds']
    ends = alignment['character_end_times_seconds']
    words, current, word_start, word_end, depth = [], '', None, None, 0

    def flush():
        nonlocal current, word_start, word_end
        if current.strip():
            words.append({'text': current.strip(), 'start': round(word_start * 1000), 'end': round(word_end * 1000)})
        current, word_start, word_end = '', None, None

    for char, start, end in zip(characters, starts, ends):
        if char == '[':
            depth += 1
            continue
        if depth:
            if char == ']':
                depth -= 1
            continue
        if char.isspace():
            flush()
            continue
        if word_start is None:
            word_start = start
        current += char
        word_end = end
    flush()
    return words


def scale_words(words, scale, limit_ms=None):
    """
    Ajusta os tempos depois de um time-stretch (scale = nova duração / duração original) e limita ao fim
    do áudio: o alinhamento do ElevenLabs pode terminar até ~80 ms depois do último sample.
    """
    result = []
    for word in words:
        start = round(word['start'] * scale)
        end = round(word['end'] * scale)
        if limit_ms is not None:
            start, end = min(start, limit_ms), min(end, limit_ms)
        result.append({'text': word['text'], 'start': start, 'end': max(end, start)})
    return result
