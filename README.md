# Locução + Legenda: do texto ao vídeo legendado

Prova de conceito (PoC) que transforma um **texto** em um **vídeo narrado e legendado**, pronto para redes sociais, em uma única página web:

1. **Locução:** o texto é narrado por uma voz sintética do [ElevenLabs](https://elevenlabs.io), que devolve o áudio e o tempo exato de cada palavra.
2. **Vídeo:** a locução é colocada em um vídeo enviado por você ou em um fundo animado gerado na hora (9:16, 16:9, 1:1 ou 4:5).
3. **Legenda:** as palavras com tempo viram uma legenda sincronizada. Você pode editar o texto, as quebras, os tempos e o estilo (fonte, cores, karaokê, animações) e vê o resultado na prévia em tempo real.
4. **Exportação:** o servidor grava a legenda no vídeo e devolve um MP4 final. A prévia e o vídeo final usam o mesmo arquivo de legenda, então o que você vê é o que sai.

> **Objetivo da PoC:** validar se dá para automatizar a produção de vídeos curtos narrados (Reels, Stories, Shorts, YouTube) com legendas editáveis e no estilo da marca, e medir custo, tempo e qualidade antes de levar a ideia para um serviço de produção.

![Visão geral da página: locução, vídeo, legenda e exportação](docs/screenshots/visao-geral.png)

---

## Sumário

- [Visão geral da arquitetura](#visão-geral-da-arquitetura)
- [Pré-requisitos](#pré-requisitos)
- [Instalação e execução](#instalação-e-execução)
- [Como usar a página](#como-usar-a-página)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [API](#api)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Testes](#testes)
- [Decisões técnicas](#decisões-técnicas)
- [Medições](#medições)
- [Limitações e próximos passos](#limitações-e-próximos-passos)
- [Problemas comuns](#problemas-comuns)

---

## Visão geral da arquitetura

```
┌──────────────────────────────┐        /api, /media         ┌──────────────────────────────┐
│  Frontend (Vite, JS puro)    │  ─────── proxy ───────────▶ │  Backend (Django + DRF)      │
│  http://localhost:5173       │                             │  http://127.0.0.1:8000       │
│                              │                             │                              │
│  • editor de texto e estilo  │                             │  • chama o ElevenLabs        │
│  • gera o arquivo .ass       │                             │  • monta o vídeo (FFmpeg)    │
│  • prévia com JASSUB/libass  │                             │  • grava a legenda (libass)  │
└──────────────────────────────┘                             │  • SQLite + arquivos locais  │
                                                             └──────────────┬───────────────┘
                                                                            │ HTTPS
                                                                            ▼
                                                                 API do ElevenLabs
                                                       (text-to-speech com timestamps)
```

| Camada | Tecnologias |
| --- | --- |
| Frontend | HTML/CSS/JavaScript sem framework, [Vite](https://vitejs.dev), [JASSUB](https://github.com/ThaUnknown/jassub) (libass em WebAssembly) para a prévia |
| Backend | Python 3.13, Django 5.1, Django REST Framework, httpx |
| Mídia | FFmpeg com libass e libx264, fornecido pelo pacote `imageio-ffmpeg` (não precisa instalar nada no sistema) |
| Legendas | Formato [ASS (Advanced SubStation Alpha)](https://fileformats.fandom.com/wiki/SubStation_Alpha), gerado no navegador |
| Persistência | SQLite (`backend/db.sqlite3`) e arquivos em `backend/media/` |

---

## Pré-requisitos

- **Python 3.13**
- **Node.js 20** ou mais recente (com npm)
- **Uma chave de API do ElevenLabs** (opcional). Sem ela, dá para testar tudo com a locução de exemplo, sem custo.
- Um navegador recente baseado em Chromium (Chrome, Edge) ou Firefox.

---

## Instalação e execução

O backend e o frontend rodam ao mesmo tempo, cada um em um terminal. Todos os comandos abaixo partem da raiz do repositório.

### 1. Configuração (uma vez)

```bash
cp .env.example .env
```

Abra o `.env` e preencha:

- `ELEVENLABS_API_KEY`: sua chave do ElevenLabs (em *Profile → API Keys* no site do ElevenLabs). **Nunca faça commit desse arquivo**; ele já está no `.gitignore`.
- `ELEVENLABS_VOICE_ID` (opcional): a voz que vem selecionada na página.

Sem a chave, a página continua funcionando com o botão **Usar locução de exemplo (sem custo)**.

### 2. Backend (terminal 1)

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

A API fica em http://127.0.0.1:8000/api/.

> No Windows, troque `venv/bin/` por `venv\Scripts\`.

### 3. Frontend (terminal 2)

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

Abra **http://localhost:5173**. O Vite repassa as rotas `/api` e `/media` para o Django em `127.0.0.1:8000`. Se o backend estiver em outro endereço:

```bash
BACKEND_URL=http://host:porta npm run dev
```

Se o backend não estiver no ar, a página mostra o aviso "Backend fora do ar".

---

## Como usar a página

A página é dividida em quatro etapas, que vão sendo liberadas em ordem.

### 1. Locução (ElevenLabs)

- Escreva o texto (até 10.000 caracteres) e escolha **voz**, **modelo**, **idioma** e **velocidade** (de 0,7x a 1,3x).
- Clique em **Gerar locução**. Isso consome créditos da sua conta ElevenLabs.
- Ou clique em **Usar locução de exemplo (sem custo)** para carregar uma narração já pronta (33 s, em português, sobre a história do café).

Modelos disponíveis:

| Modelo | Observação |
| --- | --- |
| `eleven_v4` (recomendado) | Aceita **audio tags** entre colchetes, como `[whispers]`, `[excited]` ou `[Brief pause]`, que mudam a entonação. As tags nunca aparecem na legenda. |
| `eleven_multilingual_v2` | Não aceita tags; elas são removidas do texto antes do envio. |
| `eleven_flash_v2_5` | Metade do custo; também não aceita tags. |

A pasta [examples/](examples) tem roteiros prontos para testar, incluindo um com várias audio tags ([roteiro-1min-tags.txt](examples/roteiro-1min-tags.txt)) e um texto longo de cerca de 5 minutos ([roteiro-5min.txt](examples/roteiro-5min.txt)).

### 2. Vídeo

Escolha uma das opções e clique em **Montar vídeo com a locução**:

- **Fundo gerado:** um gradiente animado no formato escolhido: 9:16 (Stories/Reels, 1080 × 1920), 16:9 (YouTube, 1920 × 1080), 1:1 (feed, 1080 × 1080) ou 4:5 (feed retrato, 1080 × 1350).
- **Seu vídeo:** envie um arquivo de vídeo. O áudio original é substituído pela locução, e o vídeo é repetido ou cortado para ter exatamente a duração da narração.

### 3. Legenda

A legenda aparece sobre o vídeo, sincronizada com a fala. Tudo o que você mudar é refletido na prévia na hora.

![Edição da legenda: "mil setecentos e vinte e sete" trocado por "1727", que herda o tempo do trecho original](docs/screenshots/edicao-legenda.png)

*Na imagem, "mil setecentos e vinte e sete" foi trocado por "1727" no texto. A palavra nova herdou o intervalo do trecho original (1,68 s a 3,63 s, linha 7 da tabela de ajuste fino), e o karaokê continua sincronizado.*

- **Texto da legenda:** corrija palavras, troque números por extenso por algarismos, mude a pontuação. Os tempos são preservados automaticamente (veja [Decisões técnicas](#decisões-técnicas)). **Cada linha da caixa de texto vira uma nova legenda.** O botão **Restaurar texto original** desfaz as edições.
- **Palavras / caracteres por legenda:** limites para quebrar a legenda automaticamente.
- **Ajuste fino dos tempos:** tabela com o início e o fim de cada palavra, que destaca a palavra que está sendo falada.
- **Estilo da legenda:**
  - Fonte: a PoC já traz Anton, Bebas Neue e Montserrat. Em **Substituir** dá para enviar suas próprias fontes (`.ttf`, `.otf` ou um `.zip`).
  - Tamanho, cores, contorno, sombra, desfoque, espaçamento e opacidade.
  - **Karaokê:** destaca a palavra falada por preenchimento, troca instantânea ou contorno, com cor configurável.
  - **Destaque de palavras:** palavras específicas (separadas por vírgula) com cor, escala e efeito próprios.
  - **Animação:** entrada da legenda (pop, bounce, rotação, transição de cor) e fade in/out.
- O arquivo `.ass` gerado pode ser **copiado** ou **baixado** para uso em outras ferramentas.

<p align="center">
  <img src="docs/screenshots/estilo-legenda.png" alt="Editor de estilo da legenda com os recursos avançados abertos" width="420">
</p>

### 4. Exportação

Clique em **Gerar vídeo final**. O backend grava a legenda no vídeo com FFmpeg + libass, usando o mesmo `.ass` e as mesmas fontes da prévia, e devolve um link para o MP4.

---

## Variáveis de ambiente

Para rodar localmente, só as duas variáveis do [.env.example](.env.example) importam: `ELEVENLABS_API_KEY` e, se quiser, `ELEVENLABS_VOICE_ID`. Todas as outras têm um valor padrão em [backend/config/settings.py](backend/config/settings.py) que já funciona. Elas estão listadas abaixo só para quem precisar mudar algum comportamento. Para isso, basta acrescentar a variável ao `.env` ou defini-la no ambiente antes de subir o backend.

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | vazio | Chave da API do ElevenLabs. Sem ela, só a locução de exemplo funciona. |
| `ELEVENLABS_VOICE_ID` | vazio | Voz pré-selecionada na página. |
| `ELEVENLABS_BASE_URL` | `https://api.elevenlabs.io` | URL base da API. |
| `ELEVENLABS_OUTPUT_FORMAT` | `mp3_44100_128` | Formato do áudio retornado. |
| `FFMPEG_PATH` | vazio | Caminho de um ffmpeg próprio. Vazio usa o do `imageio-ffmpeg`. |
| `SUBTITLE_FONTS_DIR` | `frontend/public/fonts` | Pasta com as fontes padrão usadas no burn-in. |
| `POC_MEDIA_ROOT` | `backend/media` | Onde ficam áudios, vídeos e renders gerados. |
| `DJANGO_SECRET_KEY` | valor de desenvolvimento | Chave secreta do Django. |
| `DJANGO_DEBUG` | `1` | `0` desliga o modo debug. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Hosts aceitos, separados por vírgula. |

Variável do frontend:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `BACKEND_URL` | `http://127.0.0.1:8000` | Endereço do Django para o proxy do Vite. |

---

## API

Base: `/api/`. Todas as respostas são JSON.

| Método e rota | O que faz |
| --- | --- |
| `GET /api/config/` | Modelos, idiomas, limites e se há chave configurada. |
| `GET /api/voices/` | Vozes disponíveis na conta do ElevenLabs. |
| `POST /api/narrations/` | Gera uma locução. Corpo: `{text, voice_id, model_id, language_code, speed}`. Resposta: URL do áudio, duração e `words: [{text, start, end}]` em ms. |
| `POST /api/narrations/example/` | Mesma resposta, a partir da locução de exemplo (sem custo). |
| `POST /api/narrations/<id>/video/` | Monta o vídeo. Multipart: `mode=background&aspect=9:16` ou `mode=upload&video=<arquivo>`. |
| `POST /api/narrations/<id>/renders/` | Grava a legenda. Multipart: `ass` (arquivo `.ass`) e `fonts[]` (fontes enviadas pela página). Resposta: `{url, size, elapsed_ms}`. |

Exemplo, gerando uma locução pela linha de comando:

```bash
curl -X POST http://127.0.0.1:8000/api/narrations/ \
  -H 'Content-Type: application/json' \
  -d '{"text": "Olá! Este é um teste.", "voice_id": "SEU_VOICE_ID", "model_id": "eleven_v4", "language_code": "pt", "speed": 1.0}'
```

---

## Estrutura do projeto

```
.
├── .env.example              # modelo de configuração (copie para .env)
├── docs/screenshots/         # capturas de tela usadas neste README
├── examples/                 # roteiros de exemplo para testar a locução
├── backend/                  # Django + DRF
│   ├── config/               # settings, urls, wsgi
│   ├── studio/               # app principal
│   │   ├── elevenlabs.py     # cliente da API do ElevenLabs
│   │   ├── alignment.py      # caracteres com tempo → palavras com tempo; remoção de audio tags
│   │   ├── media.py          # FFmpeg: duração, time-stretch, fundo, troca de áudio, burn-in
│   │   ├── media_urls.py     # serve /media com suporte a Range
│   │   ├── services.py       # regras do fluxo (locução → vídeo → render)
│   │   ├── views.py, urls.py # endpoints da API
│   │   ├── models.py         # Narration e Render
│   │   ├── fixtures/         # locução de exemplo (mp3 + palavras com tempo)
│   │   └── tests/            # testes da API e do alinhamento
│   └── requirements.txt
└── frontend/                 # Vite
    ├── web/                  # página: index.html, main.js, style.css
    │   └── realign.js        # realinha o texto editado com os tempos originais
    ├── src/ass/              # biblioteca que gera o arquivo .ass (estilos, efeitos, tempos)
    ├── public/fonts/         # fontes padrão (licença OFL)
    └── test/                 # testes do realinhamento
```

---

## Testes

Nenhum teste chama o ElevenLabs de verdade, então nenhum gasta créditos.

```bash
cd backend
venv/bin/python -m pytest    # API, ElevenLabs simulado e FFmpeg de verdade
```

```bash
cd frontend
npm test                     # realinhamento do texto editado com os timestamps
```

---

## Decisões técnicas

### Locução

- Usa o modelo `eleven_v4` e o endpoint `POST /v1/text-to-speech/{voice_id}/with-timestamps`, que devolve o áudio junto com o tempo de cada caractere. A partir disso o backend monta a lista de palavras com início e fim.
- **Velocidade:** o parâmetro `speed` **não** é enviado à API, porque o v4 aceita o parâmetro e o ignora sem avisar. A velocidade é aplicada depois, com time-stretch do FFmpeg (`atempo`), e os timestamps são reescalados pela razão entre as durações medidas.
- **Audio tags** (`[whispers]`, `[excited]`...) só são enviadas ao v4. Nos outros modelos elas são removidas, porque seriam lidas em voz alta. Elas nunca aparecem na legenda.

### Edição da legenda sem perder a sincronia ([realign.js](frontend/web/realign.js))

- O texto editado é comparado palavra a palavra com o original (LCS, maior subsequência comum), ignorando maiúsculas e pontuação.
- Palavras que não mudaram mantêm o tempo.
- Um trecho trocado herda o intervalo do trecho que substituiu. Exemplo: "mil setecentos e vinte e sete" virou "1727" e ficou com o intervalo de 1,68 s a 3,63 s.
- Palavras novas ocupam a pausa entre as vizinhas.
- Cada linha da caixa de texto vira uma nova legenda. Dentro de uma linha, a legenda ainda é quebrada pelo limite de palavras ou de caracteres e nos fins de frase.

### Prévia igual ao resultado final

- A prévia usa o **JASSUB** (libass compilado para WebAssembly) e a exportação usa o **libass do FFmpeg**. Como os dois renderizam o mesmo `.ass` com as mesmas fontes, a prévia e o vídeo final ficam iguais:

| Prévia no navegador (JASSUB) | Quadro do MP4 exportado (FFmpeg) |
| :---: | :---: |
| <img src="docs/screenshots/previa.png" alt="Prévia da legenda no navegador" width="270"> | <img src="docs/screenshots/video-final.png" alt="Mesmo instante no vídeo final exportado" width="270"> |
- O Vite envia os cabeçalhos COOP/COEP, que permitem `SharedArrayBuffer` e deixam o JASSUB rodar em várias threads. Sem eles, a prévia funciona em uma thread só (a página indica "Prévia ao vivo (single-thread)").

### Vídeo e mídia

- O vídeo é sempre recodificado para ter a mesma duração da locução: é repetido se for mais curto e cortado se for mais longo. As dimensões são arredondadas para números pares, como o libx264 exige. Isso dá à prévia e à exportação a mesma base.
- O Django serve `/media` com suporte a requisições `Range`. Sem isso, o Chrome não consegue avançar ou voltar no vídeo da prévia.

---

## Medições

Locução de exemplo de 33 s, fundo 1080 × 1920, máquina com 12 núcleos:

| Etapa | Tempo |
| --- | --- |
| Montar o vídeo (fundo gerado) | ~15 s |
| Gravar a legenda (karaokê, 24 legendas) | ~7 s |

---

## Limitações e próximos passos

Esta é uma PoC, feita para validar a ideia, e não está pronta para produção. Para levá-la a um serviço real:

- **Processamento assíncrono:** hoje a montagem do vídeo e o burn-in rodam dentro da requisição HTTP. Em produção, devem virar tarefas em fila (por exemplo, Celery), com a página consultando o status do job.
- **Armazenamento:** o banco é SQLite e os arquivos ficam no disco local. Em produção, o ideal é PostgreSQL e armazenamento de objetos, como o S3 via `django-storages`.
- **Interface:** a página é JavaScript puro. A lógica de legenda ([realign.js](frontend/web/realign.js) e [src/ass/](frontend/src/ass)) não depende de framework e pode ser reaproveitada como está, mas a interface precisaria ser reescrita em componentes (React, por exemplo).
- **Textos longos:** é uma chamada ao ElevenLabs por locução, com limite de 10.000 caracteres. Não há geração em blocos para textos maiores.
- **Licença do FFmpeg:** o binário do `imageio-ffmpeg` é GPL. Antes de distribuir, avalie a licença ou aponte `FFMPEG_PATH` para um ffmpeg do próprio servidor.
- **Segurança:** não há autenticação nem limite de uso. Não exponha esta PoC publicamente com uma chave do ElevenLabs configurada.

---

## Problemas comuns

| Sintoma | Causa provável e solução |
| --- | --- |
| A página mostra "Backend fora do ar" | O Django não está rodando, ou está em outro endereço. Suba o backend ou use `BACKEND_URL`. |
| O botão "Gerar locução" está desabilitado | `ELEVENLABS_API_KEY` está vazia no `.env`. Preencha e reinicie o backend. |
| "Gerar locução" retorna erro de autenticação | A chave é inválida ou não tem permissão de text-to-speech. Gere outra no site do ElevenLabs. |
| A prévia não avança nem volta no vídeo | Acesse a página pelo Vite (`localhost:5173`), não pelo Django direto, para que o proxy e os cabeçalhos estejam corretos. |
| A prévia aparece como "single-thread" | A página não está isolada (COOP/COEP). Abra pelo `npm run dev` ou `npm run preview`. |
| Erro ao enviar vídeo | O arquivo não foi reconhecido como vídeo pelo FFmpeg. Tente converter para MP4. |
