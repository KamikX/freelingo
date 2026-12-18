# Lokálne spustenie FreeLingo

## Architektura

macOS
├── VibeProxy :8317
│   └── LLM (OpenAI PLUS;...)
├── oMLX (MLX Audio) :8000
│   ├── Kokoro-82M-bf16 (TTS)
│   └── Whisper-large-v3-turbo (STT)
└── Docker
    ├── Frontend
    ├── Backend
    ├── PostgreSQL
    └── Redis


Vývojový stack zostaví aplikáciu z aktuálnych súborov v repozitári. Frontend otvor na
`http://localhost:3000`. Prehliadač sa pripája priamo na `ws://localhost:8001/ws/conversation`,
takže Caddy netreba.

1. Spusť OrbStack alebo Colima s Docker Compose. Príkazy zadávaj z koreňa repozitára. Ak ešte
   bežia kontajnery z predchádzajúceho Compose stacku, odstav ho jeho pôvodným príkazom `down`,
   aby uvoľnil porty `3000` a `8001` aj pevné názvy kontajnerov.

2. Skontroluj `.env.dev`. Pre samostatnú vývojovú databázu nastav vlastný `DATA_PATH`, napríklad
   `./data/dev`. Pri štarte backend automaticky spustí migrácie nad databázou z tohto adresára.
   Ponechaj `APP_BASE_URL=http://localhost:3000`, `CORS_ORIGINS=["http://localhost:3000"]` a
   `COOKIE_SECURE=false`.

   Spusť lokálny OpenAI-kompatibilný server na porte `8317`. V `.env.dev` je nastavené
   `OPENAI_BASE_URL=http://host.docker.internal:8317/v1` a vývojový Compose túto hodnotu odovzdá
   backendu. Server musí podporovať OpenAI Responses API (`/v1/responses`) a model nastavený
   v `OPENAI_MODEL`. Backend ho používa na tvorbu odpovedí v rozhovore aj na generovanie pomoci
   v rodnom jazyku.

   Spusť oMLX na Macu na porte `8000`. Oba modely over podľa [Test modelov](MLX-AUDIO.md#test-modelov).
   Backend v Dockeri používa tieto nastavenia z `.env.dev` alebo `.env`.

   ```dotenv
   BACKEND_HOST_PORT=8001
   TTS_PROVIDER=local
   TTS_BASE_URL=http://host.docker.internal:8000
   LOCAL_TTS_MODEL=Kokoro-82M-bf16
   LOCAL_TTS_FORMAT=wav
   TTS_VOICE=af_heart
   STT_PROVIDER=local
   STT_BASE_URL=http://host.docker.internal:8000
   LOCAL_STT_MODEL=mlx-community--whisper-large-v3-turbo-asr-fp16
   ```

   Backend doplní k adresám cesty `/v1/audio/speech` a `/v1/audio/transcriptions`.
   Prázdny `LOCAL_STT_MODEL` prepína prepis na pôvodné rozhranie Whisper `/asr`.
   Pôvodný Kokoro používa `LOCAL_TTS_MODEL=kokoro` a `LOCAL_TTS_FORMAT=mp3`.

3. `.env.dev` obsahuje vývojové heslá PostgreSQL a Redis. Backend vyžaduje aj náhodný
   `SECRET_KEY` s aspoň 32 znakmi. Vytvor ho raz do lokálneho súboru, ktorý Git ignoruje. Ak súbor
   už existuje, použi existujúci kľúč.

```sh
openssl rand -hex 32)
```

   Spusť Compose s oboma súbormi v tomto poradí. `env -u SECRET_KEY` zabráni tomu, aby lokálny
   kľúč prepísala hodnota exportovaná v termináli. `OPENAI_API_KEY` musí akceptovať server
   nastavený v `OPENAI_BASE_URL`.

```sh
# Dev
docker compose -f docker-compose.dev.local.yml --env-file .env.dev up -d --build --force-recreate --renew-anon-volumes

# Prod
docker compose -f docker-compose.local.yml  up -d

```

Stav kontajnerov môžeš pozrieť v druhom termináli.

```sh
docker compose -f docker-compose.dev.yml --env-file .env.dev  ps
```

1. Otvor [hlasový rozhovor](http://localhost:3000/conversation), prihlás sa, spusti rozhovor a povoľ
   mikrofón pre `localhost:3000`. Povedz vetu a počkaj na hlasovú odpoveď Lingu.

## Overenie WebSocketu

Spusti tento príkaz v samostatnom termináli.

```sh
curl --silent --include --no-buffer --http1.1 --max-time 3 \
  --header 'Connection: Upgrade' \
  --header 'Upgrade: websocket' \
  --header 'Sec-WebSocket-Version: 13' \
  --header 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  --header 'Origin: http://localhost:3000' \
  http://localhost:8001/ws/conversation
```

Odpoveď `101 Switching Protocols` potvrdzuje, že backend prijal WebSocket spojenie. `curl` ho po
troch sekundách ukončí. V aplikácii povedz vetu a skontroluj jej prepis aj hlasovú odpoveď. Ak
niektorý krok zlyhá, pozri logy oMLX na Macu a logy backendu v Dockeri.

```sh
docker compose -f docker-compose.dev.yml --env-file .env.dev logs --tail=100 backend
```

## Zastavenie

Príkaz `down` zastaví a odstráni vývojové kontajnery a ich sieť. Dáta v `DATA_PATH` zostanú na disku.

```sh
# Dev
docker compose -f docker-compose.dev.yml --env-file .env.dev down

# Prod
docker compose -f docker-compose.local.yml  down
```
