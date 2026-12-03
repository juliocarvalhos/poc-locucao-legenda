# PoC: locução (ElevenLabs) + legenda editável + vídeo final

Esta PoC junta as outras duas da pasta. Pela página dá para fazer o fluxo inteiro:

1. **Locução:** o texto vai para o ElevenLabs, que devolve o áudio e o tempo de cada caractere.
2. **Vídeo:** o backend troca o áudio de um vídeo enviado pela locução, ou gera um fundo animado (9:16, 16:9, 1:1 ou 4:5).
3. **Legenda:** as palavras com tempo viram uma legenda editável. O texto, as quebras, os tempos e o estilo podem ser alterados. A prévia usa o libass (JASSUB) sobre o vídeo.
4. **Exportação:** o backend grava o mesmo `.ass` da prévia no vídeo (FFmpeg + libass) e devolve o MP4.

| Parte | Origem |
| --- | --- |
| Chamada ao ElevenLabs, timestamps e velocidade | [poc-elevenlabs](../poc-elevenlabs), portado para o app Django [backend/studio](backend/studio) |
| Biblioteca ASS, editor de estilo, fontes e JASSUB | [poc-legendas](../poc-legendas), copiados para [frontend/](frontend) (mesmo visual) |
| Burn-in | Saiu do plugin do Vite e foi para o Django ([media.py](backend/studio/media.py)) |

## Como rodar

São precisos Python 3.13 e Node 20 ou mais recente. O ffmpeg vem do pacote `imageio-ffmpeg`, que já traz libass e libx264, então não é preciso instalar nada no sistema.

Backend e frontend rodam ao mesmo tempo, cada um no seu terminal. Todos os comandos partem da pasta `locucao-legenda/`.

### 1. Configuração (uma vez)

```bash
cp .env.example .env
```

Preencha `ELEVENLABS_API_KEY` no `.env`. O `ELEVENLABS_VOICE_ID` é opcional: ele define a voz que vem selecionada na página. O backend lê esse arquivo ao subir. Sem a chave, o botão **Usar locução de exemplo (sem custo)** carrega uma locução real do `eleven_v4` gerada pela poc-elevenlabs, e o resto do fluxo funciona normalmente.

### 2. Backend (Django + DRF): terminal 1

Instalação (uma vez):

```bash
cd backend
python3.13 -m venv venv
venv/bin/pip install -r requirements.txt
venv/bin/python manage.py migrate
```

Para subir:

```bash
cd backend
venv/bin/python manage.py runserver
```

A API fica em http://127.0.0.1:8000/api/. Os arquivos gerados ficam em `backend/media/` e o banco em `backend/db.sqlite3` (SQLite).

### 3. Frontend (Vite): terminal 2

Instalação (uma vez):

```bash
cd frontend
npm install
```

Para subir:

```bash
cd frontend
npm run dev
```

Abra http://localhost:5173. O Vite repassa `/api` e `/media` para o Django em `127.0.0.1:8000`. Se o backend estiver em outro endereço, use `BACKEND_URL=http://host:porta npm run dev`. Se o backend não estiver no ar, a página mostra "Backend fora do ar".

### Testes

Nenhum deles gasta créditos.

```bash
cd backend
venv/bin/python -m pytest    # API, ElevenLabs simulado, ffmpeg de verdade
```

```bash
cd frontend
npm test                     # realinhamento do texto editado com os timestamps
```

## API (Django REST Framework)

| Método e rota | O que faz |
| --- | --- |
| `GET /api/config/` | modelos, idiomas, limites e se há chave configurada |
| `GET /api/voices/` | vozes da conta (`/v2/voices`) |
| `POST /api/narrations/` | `{text, voice_id, model_id, language_code, speed}` → áudio, duração e `words: [{text,start,end}]` em ms |
| `POST /api/narrations/example/` | mesma resposta, a partir da locução salva |
| `POST /api/narrations/<id>/video/` | multipart: `mode=background&aspect=9:16` ou `mode=upload&video=<arquivo>` |
| `POST /api/narrations/<id>/renders/` | multipart: `ass` + `fonts[]` (fontes enviadas na página) → `{url, size, elapsed_ms}` |

## Decisões

- **ElevenLabs:** a PoC usa o `eleven_v4` no endpoint `POST /v1/text-to-speech/{voice_id}/with-timestamps`, que foi a recomendação da poc-elevenlabs. O `speed` não vai para a API, porque o v4 aceita o parâmetro e o ignora sem avisar. A velocidade é aplicada depois, com time-stretch (`atempo`), e os timestamps são escalados pela razão entre as durações medidas. Os audio tags só vão para o v4. Nos outros modelos eles são removidos, porque seriam lidos em voz alta, e eles nunca aparecem na legenda.
- **Edição da legenda sem perder a sincronia** ([realign.js](frontend/web/realign.js)):
  - O texto editado é comparado palavra a palavra com o original (LCS), sem considerar caixa nem pontuação.
  - Palavras que não mudaram mantêm o tempo.
  - Um trecho trocado herda o intervalo do trecho que substituiu. Por exemplo, "mil setecentos e vinte e sete" virou "1727" e ficou com 1,68 s a 3,63 s.
  - Palavras novas ocupam a pausa entre as vizinhas.
  - **Cada linha da caixa de texto vira uma nova legenda.** Dentro de uma linha, a legenda ainda é quebrada pelo limite de palavras ou de caracteres e nos fins de frase.
  - A tabela "Ajuste fino dos tempos" permite corrigir o tempo de cada palavra e marca a palavra que está sendo falada.
- **Vídeo:** o vídeo é sempre recodificado para ter a mesma duração da locução: é repetido se for mais curto e cortado se for mais longo. As dimensões são arredondadas para números pares, como o libx264 exige. Isso deixa a prévia e a exportação com a mesma base.
- **Mídia:** o Django serve `/media` com suporte a `Range`. Sem isso, o Chrome não consegue avançar ou voltar no vídeo da prévia.

## Medições (locução de exemplo de 33 s, fundo 1080 × 1920, 12 núcleos)

| Etapa | Tempo |
| --- | --- |
| Montar o vídeo (fundo gerado) | ~15 s |
| Gravar a legenda (karaokê, 24 legendas) | ~7 s |

## Limitações e próximos passos para o creatives-web-service

- **Tudo é síncrono dentro da requisição.** No produto, a montagem do vídeo e o burn-in devem virar tasks do Celery, com a página consultando o status do job.
- O banco é SQLite e os arquivos ficam no disco local. No serviço, o banco seria PostgreSQL e os arquivos iriam para o S3 com `django-storages`.
- A página é JS puro, como na poc-legendas. Os frontends usam React + MUI, então `realign.js` e `src/ass/` podem ser reaproveitados como estão, mas a interface teria de ser reescrita em componentes.
- Há uma chamada por locução, com limite de 10.000 caracteres. A geração por blocos com `target_seconds` da poc-elevenlabs não foi trazida.
- O `ffmpeg` do `imageio-ffmpeg` é GPL. Antes de distribuir, avalie a licença ou use um ffmpeg do próprio servidor (`FFMPEG_PATH`).
