"""
Regras do fluxo: gerar a locução, montar o vídeo com ela e gravar a legenda no vídeo final.
"""

import json
import tempfile
import time
import uuid
from pathlib import Path

from django.core.files import File

from studio import alignment, media
from studio.elevenlabs import MAX_CHARACTERS, MODEL_V4, ElevenLabsClient, ElevenLabsError
from studio.models import Narration, Render

FIXTURES = Path(__file__).resolve().parent / 'fixtures'
SPEED_RANGE = (0.5, 2.0)
EXAMPLE_TEXT = (
    '[Quiet, measured narration] O café chegou ao Brasil em mil setecentos e vinte e sete, trazido do Pará em uma '
    'viagem cheia de segredos. Em poucas décadas, as mudas se espalharam pelo Vale do Paraíba. No século seguinte, '
    'o grão já movia a economia do país. Ferrovias foram abertas para levar as sacas até o porto de Santos, e '
    'cidades inteiras cresceram ao redor das fazendas. [warm, reflective] Hoje, o Brasil continua sendo o maior '
    'produtor do mundo. Mas a história do café também é a história de quem trabalhou nas lavouras, e essa parte '
    'merece ser contada com cuidado.'
)


def _unique_name(prefix, extension):
    return f'{prefix}-{uuid.uuid4().hex[:10]}.{extension}'


def create_narration(text, voice_id, model_id=MODEL_V4, language_code='pt', speed=1.0, client=None):
    text = (text or '').strip()
    if not text:
        raise ValueError('Digite o texto da locução.')
    if len(text) > MAX_CHARACTERS:
        raise ValueError(f'O texto tem {len(text)} caracteres; o limite por chamada é {MAX_CHARACTERS}.')
    if not voice_id:
        raise ValueError('Escolha uma voz.')
    if not SPEED_RANGE[0] <= speed <= SPEED_RANGE[1]:
        raise ValueError(f'Velocidade fora do intervalo {SPEED_RANGE[0]}–{SPEED_RANGE[1]}.')
    # Só o v4 interpreta audio tags; nos outros modelos eles seriam lidos em voz alta.
    sent_text = text if model_id == MODEL_V4 else alignment.strip_tags(text)
    if not sent_text:
        raise ValueError('O texto só tem audio tags.')

    if client is None:
        with ElevenLabsClient() as owned:
            speech = owned.text_to_speech(sent_text, voice_id, model_id, language_code)
    else:
        speech = client.text_to_speech(sent_text, voice_id, model_id, language_code)

    with tempfile.TemporaryDirectory(prefix='narration-') as tmp:
        raw_path = Path(tmp) / 'raw.mp3'
        raw_path.write_bytes(speech.audio)
        raw_ms = media.audio_duration_ms(raw_path)
        final_path, final_ms = raw_path, raw_ms
        if abs(speed - 1.0) > 1e-3:
            final_path = Path(tmp) / 'stretched.mp3'
            media.time_stretch(raw_path, final_path, speed)
            final_ms = media.audio_duration_ms(final_path)
        words = alignment.words_from_alignment(speech.alignment)
        words = alignment.scale_words(words, final_ms / raw_ms if raw_ms else 1.0, limit_ms=final_ms)
        if not words:
            raise ElevenLabsError('O alinhamento voltou sem palavras.')

        narration = Narration(
            source=Narration.SOURCE_ELEVENLABS, text=text, voice_id=voice_id, model_id=model_id,
            language_code=language_code or '', speed=speed, request_id=speech.request_id or '',
            character_cost=speech.character_cost, duration_ms=final_ms, words=words, alignment=speech.alignment,
        )
        with final_path.open('rb') as handle:
            narration.audio.save(_unique_name('locucao', 'mp3'), File(handle), save=False)
    narration.save()
    return narration


def create_example_narration():
    """Locução já gerada pela poc-elevenlabs (eleven_v4, voz Roberta), para testar o fluxo sem gastar cota."""
    audio_path = FIXTURES / 'exemplo_pt.mp3'
    words = json.loads((FIXTURES / 'exemplo_pt_words.json').read_text(encoding='utf-8'))
    duration_ms = media.audio_duration_ms(audio_path)
    words = alignment.scale_words([{'text': w['text'], 'start': w['start'] * 1000, 'end': w['end'] * 1000}
                                   for w in words], 1.0, limit_ms=duration_ms)
    narration = Narration(
        source=Narration.SOURCE_EXAMPLE, text=EXAMPLE_TEXT, model_id=MODEL_V4, language_code='pt',
        duration_ms=duration_ms, words=words,
    )
    with audio_path.open('rb') as handle:
        narration.audio.save(_unique_name('exemplo', 'mp3'), File(handle), save=False)
    narration.save()
    return narration


def attach_video(narration, upload=None, aspect='9:16'):
    """
    upload: arquivo enviado pela página (UploadedFile) ou None para gerar um fundo.
    Salva em narration.video um MP4 com o áudio da locução e a duração dela.
    """
    with tempfile.TemporaryDirectory(prefix='video-') as tmp:
        output = Path(tmp) / 'video.mp4'
        if upload is None:
            media.background_video(narration.audio.path, output, aspect, narration.duration_ms)
        else:
            source = Path(tmp) / f'entrada{Path(upload.name).suffix[:8] or ".mp4"}'
            with source.open('wb') as handle:
                for chunk in upload.chunks():
                    handle.write(chunk)
            media.probe_video(source)  # erro claro se não for vídeo
            media.video_with_narration(source, narration.audio.path, output, narration.duration_ms)
        info = media.probe_video(output)
        if narration.video:
            narration.video.delete(save=False)
        with output.open('rb') as handle:
            narration.video.save(_unique_name('video', 'mp4'), File(handle), save=False)
    narration.video_width, narration.video_height = info['width'], info['height']
    narration.save()
    return narration


def render_final(narration, ass_text, fonts=()):
    if not narration.video:
        raise ValueError('Monte o vídeo (passo 2) antes de exportar.')
    if '[Events]' not in (ass_text or ''):
        raise ValueError('Legenda .ass inválida.')
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix='render-') as tmp:
        output = Path(tmp) / 'final.mp4'
        media.burn_subtitles(narration.video.path, ass_text, output, fonts)
        elapsed_ms = round((time.monotonic() - started) * 1000)
        render = Render(narration=narration, ass=ass_text, elapsed_ms=elapsed_ms)
        with output.open('rb') as handle:
            render.output.save(_unique_name('video-legendado', 'mp4'), File(handle), save=False)
    render.save()
    return render


