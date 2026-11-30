#!/bin/sh
# Download the model once, then run the whisper.cpp server.
#
#   WHISPER_MODEL_FILE  ggml model file name. Default: multilingual small, 5-bit (181 MiB), which
#                       decodes a 6-second clip in about 6 s on 4 CPU threads. For more accuracy on a
#                       strong server use ggml-large-v3-turbo-q5_0.bin (547 MiB, about 5x slower on CPU).
#                       For a Hindi-tuned model, put its ggml .bin in the volume and set this,
#                       or set WHISPER_MODEL_URL.
#   WHISPER_MODEL_URL   where to fetch it from (default: the ggerganov/whisper.cpp repo on Hugging Face)
#   WHISPER_THREADS     CPU threads for decoding (default 4)
set -eu

MODEL_FILE="${WHISPER_MODEL_FILE:-ggml-small-q5_1.bin}"
MODEL_URL="${WHISPER_MODEL_URL:-https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_FILE}}"
MODEL_PATH="/models/${MODEL_FILE}"

if [ ! -s "${MODEL_PATH}" ]; then
  echo "whisper: downloading ${MODEL_FILE} (first start only)"
  curl -fL --retry 5 --retry-delay 3 -o "${MODEL_PATH}.part" "${MODEL_URL}"
  mv "${MODEL_PATH}.part" "${MODEL_PATH}"
fi

# --language auto: a Marathi speaker is not forced into Hindi. The app also sends the language it expects.
exec whisper-server \
  -m "${MODEL_PATH}" \
  --host 0.0.0.0 --port 8080 \
  --language auto \
  -t "${WHISPER_THREADS:-4}"
