from studio.alignment import has_tags, scale_words, strip_tags, words_from_alignment


def test_words_from_alignment_drops_audio_tags_and_converts_to_ms():
    text = '[calm] Oi, tudo?'
    alignment = {
        'characters': list(text),
        'character_start_times_seconds': [i * 0.1 for i in range(len(text))],
        'character_end_times_seconds': [(i + 1) * 0.1 for i in range(len(text))],
    }
    words = words_from_alignment(alignment)
    assert [w['text'] for w in words] == ['Oi,', 'tudo?']
    assert words[0] == {'text': 'Oi,', 'start': 700, 'end': 1000}


def test_scale_words_applies_ratio_and_limits_to_audio_end():
    words = [{'text': 'a', 'start': 0, 'end': 1000}, {'text': 'b', 'start': 1000, 'end': 2100}]
    assert scale_words(words, 0.5, limit_ms=1000) == [
        {'text': 'a', 'start': 0, 'end': 500},
        {'text': 'b', 'start': 500, 'end': 1000},
    ]


def test_strip_tags():
    assert has_tags('[whispers] oi')
    assert strip_tags('[whispers] oi  [laughs] tudo') == 'oi tudo'
