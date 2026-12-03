"""
Operações de áudio e vídeo com o ffmpeg do pacote imageio-ffmpeg (compilado com libass, freetype e
libx264), então não é preciso ffmpeg instalado no sistema.
"""

import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import imageio_ffmpeg
from django.conf import settings

DECODE_SAMPLE_RATE = 16000
FONT_EXTENSIONS = {'.ttf', '.otf'}

# Fundos gerados para quem não envia vídeo: gradiente animado, como na poc-legendas.
BACKGROUND_SIZES = {
    '9:16': (1080, 1920),
    '16:9': (1920, 1080),
    '1:1': (1080, 1080),
    '4:5': (1080, 1350),
}

X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']


class MediaError(RuntimeError):
    pass


def ffmpeg_exe():
    return settings.FFMPEG_PATH or imageio_ffmpeg.get_ffmpeg_exe()


def run_ffmpeg(*args, cwd=None, capture=False):
    command = [ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y', *map(str, args)]
    completed = subprocess.run(command, capture_output=True, cwd=cwd, check=False)
    if completed.returncode != 0:
        raise MediaError(f'ffmpeg falhou: {completed.stderr.decode(errors="replace")[-1500:]}')
    return completed.stdout if capture else None


def audio_duration_ms(path):
    """Duração exata: decodifica para PCM e conta as amostras (o cabeçalho do MP3 é só estimativa)."""
    pcm = run_ffmpeg('-i', path, '-f', 's16le', '-ac', '1', '-ar', DECODE_SAMPLE_RATE, '-', capture=True)
    return round(len(pcm) / 2 / DECODE_SAMPLE_RATE * 1000)


def probe_video(path):
    """Resolução e duração lidas do stderr do ffmpeg (o pacote não traz ffprobe)."""
    completed = subprocess.run([ffmpeg_exe(), '-hide_banner', '-i', str(path)], capture_output=True, check=False)
    info = completed.stderr.decode(errors='replace')
    size = re.search(r'Stream #.*Video:.*?(\d{2,5})x(\d{2,5})', info)
    duration = re.search(r'Duration: (\d+):(\d+):(\d+(?:\.\d+)?)', info)
    if not size:
        raise MediaError('Não foi possível ler o vídeo: o arquivo não tem uma faixa de vídeo válida.')
    width, height = int(size.group(1)), int(size.group(2))
    rotation = re.search(r'rotation of (-?\d+(?:\.\d+)?) degrees|rotate\s*:\s*(-?\d+)', info)
    if rotation and abs(round(float(rotation.group(1) or rotation.group(2)))) % 180 == 90:
        width, height = height, width  # vídeo de celular gravado em pé: o ffmpeg gira ao recodificar
    duration_ms = None
    if duration:
        hours, minutes, seconds = duration.groups()
        duration_ms = round(((int(hours) * 60 + int(minutes)) * 60 + float(seconds)) * 1000)
    return {'width': width, 'height': height, 'duration_ms': duration_ms}


def _atempo_chain(tempo):
    filters = []
    while tempo > 2.0:
        filters.append('atempo=2.0')
        tempo /= 2.0
    while tempo < 0.5:
        filters.append('atempo=0.5')
        tempo /= 0.5
    filters.append(f'atempo={tempo:.6f}')
    return ','.join(filters)


def time_stretch(source, destination, tempo):
    """Muda a velocidade sem mudar o tom. tempo > 1 acelera: nova duração = duração / tempo."""
    run_ffmpeg('-i', source, '-filter:a', _atempo_chain(tempo), '-c:a', 'libmp3lame', '-b:a', '128k', destination)


def background_video(audio, output, aspect, duration_ms):
    """Vídeo com fundo em gradiente animado, da duração exata da locução."""
    if aspect not in BACKGROUND_SIZES:
        raise MediaError(f'Formato inválido: {aspect}. Use um de: {", ".join(BACKGROUND_SIZES)}.')
    width, height = BACKGROUND_SIZES[aspect]
    gradient = f'gradients=s={width}x{height}:speed=0.01:c0=0x1d2b64:c1=0x6a3093:c2=0x0f9b8e:nb_colors=3:r=30'
    run_ffmpeg(
        '-f', 'lavfi', '-i', gradient, '-i', audio,
        # -t em vez de -shortest: com uma fonte lavfi infinita, o -shortest passa ~1 s do fim do áudio.
        '-map', '0:v', '-map', '1:a', '-t', f'{duration_ms / 1000:.3f}', *X264, '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart', output,
    )


def video_with_narration(video, audio, output, duration_ms):
    """
    Troca o áudio do vídeo pela locução. O vídeo é repetido (se for mais curto) ou cortado (se for mais
    longo) para durar exatamente o mesmo que a locução.
    """
    run_ffmpeg(
        '-stream_loop', '-1', '-i', video, '-i', audio,
        '-map', '0:v:0', '-map', '1:a:0', '-t', f'{duration_ms / 1000:.3f}',
        # libx264 exige largura e altura pares
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1',
        *X264, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output,
    )


def burn_subtitles(video, ass_text, output, extra_fonts=()):
    """
    Grava a legenda no vídeo (burn-in) com o libass, o mesmo motor da prévia (JASSUB). As fontes padrão
    e as enviadas pela página vão para uma pasta temporária, passada ao filtro como fontsdir.
    extra_fonts: [(nome_do_arquivo, bytes)].
    """
    with tempfile.TemporaryDirectory(prefix='burn-') as tmp:
        tmp = Path(tmp)
        fonts_dir = tmp / 'fonts'
        fonts_dir.mkdir()
        default_dir = Path(settings.SUBTITLE_FONTS_DIR)
        if default_dir.is_dir():
            for font in default_dir.iterdir():
                if font.suffix.lower() in FONT_EXTENSIONS:
                    shutil.copy(font, fonts_dir / font.name)
        for name, data in extra_fonts:
            safe = re.sub(r'[^\w.-]+', '_', Path(name).name) or 'fonte.ttf'
            if Path(safe).suffix.lower() in FONT_EXTENSIONS:
                (fonts_dir / safe).write_bytes(data)
        (tmp / 'legenda.ass').write_text(ass_text, encoding='utf-8')
        # Caminhos relativos (cwd = pasta temporária): evita escapar ":" e "\" dentro do filtergraph.
        run_ffmpeg(
            '-i', Path(video).resolve(), '-vf', 'ass=filename=legenda.ass:fontsdir=fonts',
            *X264, '-c:a', 'copy', '-movflags', '+faststart', Path(output).resolve(), cwd=tmp,
        )
