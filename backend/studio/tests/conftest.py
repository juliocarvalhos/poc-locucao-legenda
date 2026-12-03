import base64
import json

import httpx
import pytest

from studio import media, services
from studio.elevenlabs import ElevenLabsClient

TEXT = '[whispers] Olá mundo, tudo bem?'


def _alignment(text, seconds):
    """Alinhamento falso: caracteres distribuídos igualmente pela duração."""
    step = seconds / len(text)
    return {
        'characters': list(text),
        'character_start_times_seconds': [round(i * step, 3) for i in range(len(text))],
        'character_end_times_seconds': [round((i + 1) * step, 3) for i in range(len(text))],
    }


@pytest.fixture(autouse=True)
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path / 'media'
    settings.ELEVENLABS_API_KEY = 'test-key'
    settings.ELEVENLABS_VOICE_ID = 'voz-padrao'
    return settings.MEDIA_ROOT


@pytest.fixture(scope='session')
def tone_mp3(tmp_path_factory):
    path = tmp_path_factory.mktemp('audio') / 'tone.mp3'
    media.run_ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libmp3lame', '-b:a', '64k', path)
    return path


@pytest.fixture(scope='session')
def short_video(tmp_path_factory):
    path = tmp_path_factory.mktemp('video') / 'curto.mp4'
    media.run_ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=321x241:rate=25:duration=0.8', '-c:v', 'mpeg4', path)
    return path


@pytest.fixture
def fake_elevenlabs(monkeypatch, tone_mp3):
    """Troca o cliente real por um que responde localmente. Guarda as requisições em .requests."""
    requests = []

    def handler(request):
        requests.append(request)
        if request.url.path == '/v2/voices':
            return httpx.Response(200, json={'voices': [
                {'voice_id': 'b', 'name': 'Bruna', 'labels': {'language': 'pt', 'accent': 'brazilian'}},
                {'voice_id': 'a', 'name': 'Ana', 'labels': {}},
            ]})
        body = json.loads(request.content)
        if body['text'] == 'erro':
            return httpx.Response(422, json={'detail': {'message': 'texto recusado'}})
        return httpx.Response(
            200,
            headers={'request-id': 'req-123', 'character-cost': str(len(body['text']))},
            json={'audio_base64': base64.b64encode(tone_mp3.read_bytes()).decode(),
                  'alignment': _alignment(body['text'], 2.05)},
        )

    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(services, 'ElevenLabsClient', lambda: ElevenLabsClient(transport=transport))
    monkeypatch.setattr('studio.views.elevenlabs.ElevenLabsClient', lambda: ElevenLabsClient(transport=transport))
    return requests
