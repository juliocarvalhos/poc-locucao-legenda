import json

import pytest

from studio import media
from studio.models import Narration

pytestmark = pytest.mark.django_db


def post_narration(client, **data):
    body = {'text': '[whispers] Olá mundo, tudo bem?', 'voice_id': 'v1', 'language_code': 'pt', **data}
    return client.post('/api/narrations/', body, content_type='application/json')


def test_config(client):
    data = client.get('/api/config/').json()
    assert data['has_api_key'] is True
    assert data['default_voice_id'] == 'voz-padrao'
    assert data['models'][0]['id'] == 'eleven_v4'


def test_voices(client, fake_elevenlabs):
    voices = client.get('/api/voices/').json()['voices']
    assert [v['name'] for v in voices] == ['Ana', 'Bruna']
    assert voices[1]['details'] == 'pt, brazilian'


def test_create_narration_with_v4(client, fake_elevenlabs):
    response = post_narration(client)
    assert response.status_code == 201, response.content
    data = response.json()
    sent = json.loads(fake_elevenlabs[-1].content)
    assert fake_elevenlabs[-1].url.path == '/v1/text-to-speech/v1/with-timestamps'
    assert sent == {'text': '[whispers] Olá mundo, tudo bem?', 'model_id': 'eleven_v4', 'language_code': 'pt'}
    assert [w['text'] for w in data['words']] == ['Olá', 'mundo,', 'tudo', 'bem?']
    assert data['request_id'] == 'req-123'
    assert 1900 <= data['duration_ms'] <= 2200
    assert data['words'][-1]['end'] <= data['duration_ms']
    assert client.get(data['audio_url']).status_code == 200


def test_speed_is_time_stretch_and_scales_timestamps(client, fake_elevenlabs):
    normal = post_narration(client).json()
    fast = post_narration(client, speed=1.25).json()
    assert 'speed' not in json.dumps(json.loads(fake_elevenlabs[-1].content))  # nunca vai para a API
    assert abs(fast['duration_ms'] - normal['duration_ms'] / 1.25) < 60
    ratio = fast['words'][2]['start'] / normal['words'][2]['start']
    assert abs(ratio - 0.8) < 0.03


def test_tags_are_removed_for_models_without_tag_support(client, fake_elevenlabs):
    post_narration(client, model_id='eleven_multilingual_v2')
    assert json.loads(fake_elevenlabs[-1].content)['text'] == 'Olá mundo, tudo bem?'


def test_elevenlabs_error_is_returned_to_the_page(client, fake_elevenlabs):
    response = post_narration(client, text='erro')
    assert response.status_code == 400
    assert 'texto recusado' in response.json()['error']


def test_validation(client, fake_elevenlabs):
    assert post_narration(client, text='  ').status_code == 400
    assert post_narration(client, text='x' * 10_001).status_code == 400
    assert post_narration(client, speed=5).status_code == 400


def test_example_narration_needs_no_api_call(client, fake_elevenlabs):
    data = client.post('/api/narrations/example/').json()
    assert not fake_elevenlabs
    assert data['source'] == 'example'
    assert len(data['words']) > 80
    assert data['words'][-1]['end'] <= data['duration_ms']


def test_background_video_then_render(client, fake_elevenlabs):
    narration = post_narration(client).json()
    video = client.post(f'/api/narrations/{narration["id"]}/video/', {'mode': 'background', 'aspect': '1:1'}).json()
    assert (video['video_width'], video['video_height']) == (1080, 1080)

    path = Narration.objects.get(pk=narration['id']).video.path
    info = media.probe_video(path)
    assert abs(info['duration_ms'] - narration['duration_ms']) < 80

    ranged = client.get(video['video_url'], HTTP_RANGE='bytes=0-99')
    assert ranged.status_code == 206 and len(ranged.content) == 100

    ass = ('[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1080\n\n[V4+ Styles]\n'
           'Format: Name, Fontname, Fontsize, PrimaryColour, Bold\nStyle: Default,Montserrat,80,&H00FFFFFF,-1\n\n'
           '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
           'Dialogue: 0,0:00:00.00,0:00:01.50,Default,,0,0,0,,Olá mundo\n')
    response = client.post(f'/api/narrations/{narration["id"]}/renders/', {'ass': ass})
    assert response.status_code == 201, response.content
    render = response.json()
    assert render['size'] > 0
    assert media.probe_video(media.Path(Narration.objects.get(pk=narration['id']).renders.get().output.path))


def test_uploaded_video_is_looped_to_narration_length(client, fake_elevenlabs, short_video):
    narration = post_narration(client).json()
    with short_video.open('rb') as handle:
        response = client.post(f'/api/narrations/{narration["id"]}/video/', {'mode': 'upload', 'video': handle})
    assert response.status_code == 200, response.content
    data = response.json()
    assert (data['video_width'], data['video_height']) == (320, 240)  # ajustado para dimensões pares
    info = media.probe_video(Narration.objects.get(pk=narration['id']).video.path)
    assert abs(info['duration_ms'] - narration['duration_ms']) < 150


def test_invalid_upload_and_render_without_video(client, fake_elevenlabs, tmp_path):
    narration = post_narration(client).json()
    bogus = tmp_path / 'nao-e-video.mp4'
    bogus.write_text('nada')
    with bogus.open('rb') as handle:
        response = client.post(f'/api/narrations/{narration["id"]}/video/', {'mode': 'upload', 'video': handle})
    assert response.status_code == 422
    response = client.post(f'/api/narrations/{narration["id"]}/renders/', {'ass': '[Events]'})
    assert response.status_code == 400
