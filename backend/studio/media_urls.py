"""
Serve MEDIA_ROOT com suporte a Range (HTTP 206). O django.views.static.serve não aceita Range, e sem
isso o Chrome não consegue avançar ou voltar o vídeo da prévia. Em produção, quem serve é o S3/Nginx.
"""

import mimetypes
import re
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.urls import path
from django.utils._os import safe_join

RANGE = re.compile(r'bytes=(\d*)-(\d*)$')


def serve_media(request, file_path):
    try:
        full_path = safe_join(settings.MEDIA_ROOT, file_path)
    except Exception as exc:  # SuspiciousFileOperation: caminho fora de MEDIA_ROOT
        raise Http404 from exc
    path_obj = Path(full_path)
    if not path_obj.is_file():
        raise Http404
    size = path_obj.stat().st_size
    content_type = mimetypes.guess_type(full_path)[0] or 'application/octet-stream'
    match = RANGE.match(request.headers.get('Range', ''))
    if match and (match.group(1) or match.group(2)):
        if match.group(1):
            start = int(match.group(1))
            end = min(int(match.group(2)) if match.group(2) else size - 1, size - 1)
        else:  # bytes=-N: os últimos N bytes
            start, end = max(0, size - int(match.group(2))), size - 1
        if start > end or start >= size:
            response = HttpResponse(status=416)
            response['Content-Range'] = f'bytes */{size}'
            return response
        with path_obj.open('rb') as handle:
            handle.seek(start)
            data = handle.read(end - start + 1)
        response = HttpResponse(data, status=206, content_type=content_type)
        response['Content-Range'] = f'bytes {start}-{end}/{size}'
    else:
        response = FileResponse(path_obj.open('rb'), content_type=content_type)
    response['Accept-Ranges'] = 'bytes'
    # A página roda isolada (COOP/COEP) para o JASSUB usar threads; a mídia precisa permitir isso.
    response['Cross-Origin-Resource-Policy'] = 'same-origin'
    if request.GET.get('download'):
        response['Content-Disposition'] = f'attachment; filename="{path_obj.name}"'
    return response


urlpatterns = [path('<path:file_path>', serve_media)]
