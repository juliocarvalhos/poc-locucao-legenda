from django.conf import settings
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.views import exception_handler as drf_exception_handler

from studio import elevenlabs, media, services
from studio.models import Narration


def exception_handler(exc, context):
    """Erros previsíveis viram {"error": "..."} com o status certo, para a página mostrar a mensagem."""
    if isinstance(exc, elevenlabs.ElevenLabsError):
        code = status.HTTP_400_BAD_REQUEST if exc.status in (400, 422) else status.HTTP_502_BAD_GATEWAY
        return Response({'error': str(exc)}, status=code)
    if isinstance(exc, ValueError):
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if isinstance(exc, media.MediaError):
        return Response({'error': str(exc)}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)
    response = drf_exception_handler(exc, context)
    if response is not None and isinstance(response.data, dict) and 'detail' in response.data:
        response.data = {'error': str(response.data['detail'])}
    return response


def narration_data(narration):
    return {
        'id': narration.id,
        'source': narration.source,
        'text': narration.text,
        'voice_id': narration.voice_id,
        'model_id': narration.model_id,
        'language_code': narration.language_code,
        'speed': narration.speed,
        'request_id': narration.request_id,
        'character_cost': narration.character_cost,
        'audio_url': narration.audio.url,
        'duration_ms': narration.duration_ms,
        'words': narration.words,
        'video_url': narration.video.url if narration.video else None,
        'video_width': narration.video_width,
        'video_height': narration.video_height,
    }


class ConfigView(APIView):
    def get(self, request):
        return Response({
            'has_api_key': bool(settings.ELEVENLABS_API_KEY),
            'default_voice_id': settings.ELEVENLABS_VOICE_ID,
            'models': elevenlabs.MODELS,
            'languages': elevenlabs.LANGUAGES,
            'max_characters': elevenlabs.MAX_CHARACTERS,
            'speed_range': services.SPEED_RANGE,
            'background_sizes': list(media.BACKGROUND_SIZES),
        })


class VoicesView(APIView):
    def get(self, request):
        with elevenlabs.ElevenLabsClient() as client:
            return Response({'voices': client.voices()})


class NarrationListView(APIView):
    def post(self, request):
        data = request.data
        try:
            speed = float(data.get('speed', 1.0))
        except (TypeError, ValueError):
            raise ValueError('Velocidade inválida.')
        narration = services.create_narration(
            text=data.get('text', ''),
            voice_id=(data.get('voice_id') or settings.ELEVENLABS_VOICE_ID or '').strip(),
            model_id=data.get('model_id') or elevenlabs.MODEL_V4,
            language_code=data.get('language_code') or None,
            speed=speed,
        )
        return Response(narration_data(narration), status=status.HTTP_201_CREATED)


class ExampleNarrationView(APIView):
    def post(self, request):
        return Response(narration_data(services.create_example_narration()), status=status.HTTP_201_CREATED)


class NarrationDetailView(APIView):
    def get(self, request, pk):
        return Response(narration_data(get_object_or_404(Narration, pk=pk)))


class NarrationVideoView(APIView):
    def post(self, request, pk):
        narration = get_object_or_404(Narration, pk=pk)
        upload = request.FILES.get('video')
        if request.data.get('mode') == 'upload' and upload is None:
            raise ValueError('Envie um arquivo de vídeo.')
        services.attach_video(narration, upload=upload, aspect=request.data.get('aspect') or '9:16')
        return Response(narration_data(narration))


class NarrationRenderView(APIView):
    def post(self, request, pk):
        narration = get_object_or_404(Narration, pk=pk)
        fonts = [(item.name, item.read()) for item in request.FILES.getlist('fonts')]
        render = services.render_final(narration, request.data.get('ass', ''), fonts)
        return Response({
            'id': render.id,
            'url': render.output.url,
            'size': render.output.size,
            'elapsed_ms': render.elapsed_ms,
        }, status=status.HTTP_201_CREATED)
