# MLX-AUDIO cez oMLX

| Úloha | Model z Hugging Face |
|---|---|
| **Prepis reči (STT)** | [`mlx-community/whisper-large-v3-turbo-asr-fp16`](https://huggingface.co/mlx-community/whisper-large-v3-turbo-asr-fp16) · Tento variant je priamo zdokumentovaný pre MLX-Audio. Karta kratšieho názvu `whisper-large-v3-turbo` uvádza použitie cez `mlx-whisper`.) |
| **Čítanie nahlas (TTS)** | [`mlx-community/Kokoro-82M-bf16`](https://huggingface.co/mlx-community/Kokoro-82M-bf16) · Na americkú angličtinu začni hlasom `af_heart`.) |



## Test modelov
```sh
OMLX_URL="http://127.0.0.1:8000"
curl -fsS "$OMLX_URL/v1/models"
```

```sh
TTS_MODEL="Kokoro-82M-bf16"

curl -fsS "$OMLX_URL/v1/audio/speech" \
  -H 'Content-Type: application/json' \
  -d "{
    \"model\": \"$TTS_MODEL\",
    \"input\": \"Hello Kamil. This is a local voice test.\",
    \"voice\": \"af_heart\",
    \"response_format\": \"wav\"
  }" \
  -o /tmp/omlx-kokoro.wav \
  -w 'TTS: %{time_total} s, %{size_download} B\n' &&
  afplay /tmp/omlx-kokoro.wav
```

```sh
STT_MODEL="mlx-community--whisper-large-v3-turbo-asr-fp16"
curl -fsS "$OMLX_URL/v1/audio/transcriptions" \
  -F "model=$STT_MODEL" \
  -F 'file=@/tmp/omlx-kokoro.wav' \
  -F 'language=en' \
  -w '\nSTT: %{time_total} s\n'
```