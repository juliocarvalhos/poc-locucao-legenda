"""
Settings da PoC. Tudo que é segredo ou muda por ambiente vem de variáveis de ambiente
(ou do arquivo locucao-legenda/.env, lido só para facilitar o uso local).
"""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BASE_DIR.parent


def _load_dotenv(path):
    if not path.is_file():
        return
    for line in path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(PROJECT_DIR / '.env')

SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', 'poc-locucao-legenda-dev-only')
DEBUG = os.environ.get('DJANGO_DEBUG', '1') == '1'
ALLOWED_HOSTS = os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')

INSTALLED_APPS = [
    'django.contrib.contenttypes',
    'django.contrib.auth',
    'rest_framework',
    'studio',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.common.CommonMiddleware',
]

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'

# SQLite só para a PoC; no creatives-web-service isto vira o PostgreSQL.
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}

LANGUAGE_CODE = 'pt-br'
TIME_ZONE = 'America/Sao_Paulo'
USE_I18N = True
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Arquivos gerados (locuções, vídeos montados e vídeos finais). Em produção: S3 via django-storages.
MEDIA_ROOT = Path(os.environ.get('POC_MEDIA_ROOT', BASE_DIR / 'media'))
MEDIA_URL = '/media/'

# O .ass com karaokê de uma locução longa passa de 1 MB; o limite padrão (2,5 MB) é apertado.
DATA_UPLOAD_MAX_MEMORY_SIZE = 20 * 1024 * 1024

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.AllowAny'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'UNAUTHENTICATED_USER': None,
    'EXCEPTION_HANDLER': 'studio.views.exception_handler',
}

# ---- ElevenLabs -------------------------------------------------------------------------------
ELEVENLABS_API_KEY = os.environ.get('ELEVENLABS_API_KEY', '').strip()
ELEVENLABS_VOICE_ID = os.environ.get('ELEVENLABS_VOICE_ID', '').strip()
ELEVENLABS_BASE_URL = os.environ.get('ELEVENLABS_BASE_URL', 'https://api.elevenlabs.io')
ELEVENLABS_OUTPUT_FORMAT = os.environ.get('ELEVENLABS_OUTPUT_FORMAT', 'mp3_44100_128')
ELEVENLABS_TIMEOUT_SECONDS = 600

# ---- Mídia ------------------------------------------------------------------------------------
# Vazio = ffmpeg do pacote imageio-ffmpeg (já vem com libass, freetype e libx264).
FFMPEG_PATH = os.environ.get('FFMPEG_PATH', '')
# Fontes padrão da legenda: as mesmas que a página carrega na prévia.
SUBTITLE_FONTS_DIR = Path(os.environ.get('SUBTITLE_FONTS_DIR', PROJECT_DIR / 'frontend' / 'public' / 'fonts'))
