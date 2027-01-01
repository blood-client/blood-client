# syntax=docker/dockerfile:1.7

# One image with the database (`blood-state`) and the command line tool (`scripts/bloodclient-cli.sh`).
#
#   docker build -t bloodclient:latest .
#
# Only the tool, without compiling anything:
#   docker build --target runtime-base -t bloodclient:cli .

ARG UBUNTU_BASE=ubuntu:24.04
ARG BLOOD_VERSION=0.0.28
ARG RUST_TOOLCHAIN=stable

# ------------------------------------------------------------------------------
# Stage 1: the database, in Blood
# ------------------------------------------------------------------------------
FROM ${UBUNTU_BASE} AS blood-builder

ARG BLOOD_VERSION
ENV DEBIAN_FRONTEND=noninteractive HOME=/root

RUN apt-get update -qq \
    && apt-get install -y -qq --no-install-recommends ca-certificates clang curl libc6-dev lld rsync unzip xz-utils \
    && rm -rf /var/lib/apt/lists/*

RUN curl --proto '=https' --tlsv1.2 -fsSL -o /tmp/install.sh https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh \
    && sh /tmp/install.sh --version "${BLOOD_VERSION}" \
    && rm /tmp/install.sh

WORKDIR /src
COPY state ./state

RUN bash state/blood.sh build \
    && install -D -m 0755 /root/.cache/blood-state/main/bin/blood-state /out/blood-state

# ------------------------------------------------------------------------------
# Stage 2: what every image needs to run, and the command line tool
# ------------------------------------------------------------------------------
FROM ${UBUNTU_BASE} AS runtime-base

ENV DEBIAN_FRONTEND=noninteractive \
    BLOOD_DATA_DIR=/data \
    STATE_HOST=0.0.0.0 \
    STATE_PORT=8090 \
    STATE_DIR=/data/db \
    EDGE_HOST=0.0.0.0 \
    EDGE_PORT=8095 \
    EDGE_COLO=LOCAL

RUN apt-get update -qq \
    && apt-get install -y -qq --no-install-recommends bash ca-certificates curl jq procps \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 blood \
    && useradd --system --uid 10001 --gid blood --no-create-home --home-dir /data --shell /usr/sbin/nologin blood \
    && mkdir -p /data/db \
    && chown -R blood:blood /data

COPY scripts/bloodclient-cli.sh /usr/local/bin/bloodclient
RUN chmod 0755 /usr/local/bin/bloodclient

EXPOSE 4790 8090

LABEL org.opencontainers.image.title="Blood Client" \
      org.opencontainers.image.description="Solana's blocks checked, its accounts kept, and the RPC that answers from them" \
      org.opencontainers.image.source="https://github.com/blood-client/blood-client" \
      org.opencontainers.image.licenses="MIT"

ENTRYPOINT ["/usr/local/bin/bloodclient"]
CMD ["--help"]

# ------------------------------------------------------------------------------
# Stage 3: the whole image
# ------------------------------------------------------------------------------
FROM runtime-base AS runtime

COPY --from=blood-builder /out/blood-state /usr/local/bin/blood-state

USER blood
WORKDIR /data

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["/usr/local/bin/bloodclient", "healthcheck"]

CMD ["status"]
