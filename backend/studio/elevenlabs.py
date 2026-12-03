"""
Cliente mínimo do ElevenLabs para a PoC. Usa o endpoint recomendado pela poc-elevenlabs:
POST /v1/text-to-speech/{voice_id}/with-timestamps (áudio + alinhamento por caractere na mesma resposta).
"""

import base64
import json
from dataclasses import dataclass

import httpx
from django.conf import settings

MODEL_V4 = 'eleven_v4'
MODELS = [
    {'id': MODEL_V4, 'name': 'Eleven v4 (recomendado)', 'supports_tags': True},
    {'id': 'eleven_multilingual_v2', 'name': 'Multilingual v2', 'supports_tags': False},
    {'id': 'eleven_flash_v2_5', 'name': 'Flash v2.5 (metade do custo)', 'supports_tags': False},
]
LANGUAGES = [
    {'code': 'pt', 'name': 'Português'},
    {'code': 'es', 'name': 'Espanhol'},
    {'code': 'en', 'name': 'Inglês'},
]
MAX_CHARACTERS = 10_000


class ElevenLabsError(Exception):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


@dataclass
class Speech:
    audio: bytes
    alignment: dict
    request_id: str | None
    character_cost: int | None


def _error_message(response):
    try:
        payload = response.json()
    except ValueError:
        return response.text[:500] or f'HTTP {response.status_code}'
    detail = payload.get('detail', payload) if isinstance(payload, dict) else payload
    if isinstance(detail, dict):
        return detail.get('message') or json.dumps(detail, ensure_ascii=False)
    return json.dumps(detail, ensure_ascii=False)


class ElevenLabsClient:
    def __init__(self, api_key=None, base_url=None, transport=None):
        api_key = api_key or settings.ELEVENLABS_API_KEY
        if not api_key:
            raise ElevenLabsError('Defina ELEVENLABS_API_KEY no ambiente (ou em locucao-legenda/.env).')
        self._http = httpx.Client(
            base_url=base_url or settings.ELEVENLABS_BASE_URL,
            headers={'xi-api-key': api_key},
            timeout=settings.ELEVENLABS_TIMEOUT_SECONDS,
            transport=transport,
        )

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self._http.close()

    def _request(self, method, path, **kwargs):
        try:
            response = self._http.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise ElevenLabsError(f'Falha de rede ao chamar o ElevenLabs: {exc}') from exc
        if not response.is_success:
            raise ElevenLabsError(f'ElevenLabs respondeu {response.status_code}: {_error_message(response)}',
                                  status=response.status_code)
        return response

    def voices(self):
        data = self._request('GET', '/v2/voices', params={'page_size': 100}).json()
        voices = []
        for voice in data.get('voices', []):
            labels = voice.get('labels') or {}
            details = [labels.get(key) for key in ('language', 'accent', 'gender', 'description') if labels.get(key)]
            voices.append({
                'id': voice['voice_id'],
                'name': voice.get('name') or voice['voice_id'],
                'category': voice.get('category'),
                'details': ', '.join(details),
            })
        return sorted(voices, key=lambda item: item['name'].lower())

    def text_to_speech(self, text, voice_id, model_id, language_code=None):
        """
        Não envia `speed`: no v4 o parâmetro é aceito e ignorado sem aviso. A velocidade é aplicada
        depois, por time-stretch (ver media.time_stretch).
        """
        body = {'text': text, 'model_id': model_id}
        if language_code:
            body['language_code'] = language_code
        response = self._request(
            'POST',
            f'/v1/text-to-speech/{voice_id}/with-timestamps',
            params={'output_format': settings.ELEVENLABS_OUTPUT_FORMAT},
            json=body,
        )
        payload = response.json()
        if not payload.get('audio_base64') or not payload.get('alignment'):
            raise ElevenLabsError('Resposta do ElevenLabs sem áudio ou sem alinhamento.')
        cost = response.headers.get('character-cost')
        return Speech(
            audio=base64.b64decode(payload['audio_base64']),
            alignment=payload['alignment'],
            request_id=response.headers.get('request-id'),
            character_cost=int(cost) if cost and cost.isdigit() else None,
        )
