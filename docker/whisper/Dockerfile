# whisper.cpp server: speech recognition on our own machine (docs/adr/0011).
#
# Built from source so the image does not depend on a registry tag we have not verified.
# Pin a release with:  docker compose ... build --build-arg WHISPER_CPP_REF=<tag>
# The model is downloaded on first start into the `whisper-models` volume, not baked in.

FROM debian:bookworm-slim AS build
ARG WHISPER_CPP_REF=master
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 --branch "${WHISPER_CPP_REF}" https://github.com/ggml-org/whisper.cpp .
# The server's README names the binary build/bin/whisper-server.
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
 && cmake --build build -j --config Release --target whisper-server

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --create-home --uid 10001 whisper \
 && mkdir /models && chown whisper /models
COPY --from=build /src/build/bin/whisper-server /usr/local/bin/whisper-server
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod +x /usr/local/bin/entrypoint.sh
USER whisper
VOLUME /models
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
