from django.db import models


class Narration(models.Model):
    """Uma locução gerada pelo ElevenLabs, com os timestamps por palavra e o vídeo montado com ela."""

    SOURCE_ELEVENLABS = 'elevenlabs'
    SOURCE_EXAMPLE = 'example'

    created_at = models.DateTimeField(auto_now_add=True)
    source = models.CharField(max_length=20, default=SOURCE_ELEVENLABS)
    text = models.TextField()
    voice_id = models.CharField(max_length=64, blank=True)
    model_id = models.CharField(max_length=64, blank=True)
    language_code = models.CharField(max_length=8, blank=True)
    speed = models.FloatField(default=1.0)
    request_id = models.CharField(max_length=64, blank=True)
    character_cost = models.PositiveIntegerField(null=True, blank=True)

    audio = models.FileField(upload_to='narrations/')
    duration_ms = models.PositiveIntegerField()
    # [{'text', 'start', 'end'}] em ms, já ajustados pela velocidade. É o ponto de partida da legenda.
    words = models.JSONField(default=list)
    # Resposta original (caracteres + tempos em segundos), guardada para auditoria e reprocessamento.
    alignment = models.JSONField(null=True, blank=True)

    # Vídeo (enviado ou gerado) com o áudio trocado pela locução: é ele que a página usa na prévia.
    video = models.FileField(upload_to='videos/', blank=True)
    video_width = models.PositiveIntegerField(null=True, blank=True)
    video_height = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class Render(models.Model):
    """Vídeo final: vídeo montado + legenda gravada (burn-in)."""

    narration = models.ForeignKey(Narration, on_delete=models.CASCADE, related_name='renders')
    created_at = models.DateTimeField(auto_now_add=True)
    ass = models.TextField()
    output = models.FileField(upload_to='renders/')
    elapsed_ms = models.PositiveIntegerField()

    class Meta:
        ordering = ['-created_at']
