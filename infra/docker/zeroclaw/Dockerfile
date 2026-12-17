# Agent Factory — imagen real de ZeroClaw.
# Usa el binario musl oficial del release v0.9.1 (amd64/arm64) descargado en build:
# no compilamos Rust en la Mac. El tarball incluye el binario, zerocode y el web dashboard.
FROM alpine:3.23

ARG TARGETARCH
ARG ZEROCLAW_VERSION=v0.9.1
ARG ZEROCLAW_ARM64_SHA256="fa489ca807cd731157b66f736d5107e56544f3c01167689bb48163e3dfe82c8b"
ARG ZEROCLAW_AMD64_SHA256="0fee052e761f3c36ac83c39f2003ab3b5c58d36059f1ab3c4457051f6b1700ff"

RUN apk add --no-cache bash ca-certificates curl git tzdata \
    && case "$TARGETARCH" in \
         arm64) asset="aarch64-unknown-linux-musl"; sha="${ZEROCLAW_ARM64_SHA256}" ;; \
         amd64) asset="x86_64-unknown-linux-musl"; sha="${ZEROCLAW_AMD64_SHA256}" ;; \
         *) echo "unsupported arch: $TARGETARCH" >&2; exit 1 ;; \
       esac \
    && curl -fsSL -o /tmp/zeroclaw.tar.gz \
       "https://github.com/zeroclaw-labs/zeroclaw/releases/download/${ZEROCLAW_VERSION}/zeroclaw-${asset}.tar.gz" \
    && if [ -n "$sha" ]; then echo "${sha}  /tmp/zeroclaw.tar.gz" | sha256sum -c -; fi \
    && mkdir -p /tmp/zc /usr/share/zeroclawlabs \
    && tar -xzf /tmp/zeroclaw.tar.gz -C /tmp/zc \
    && install -m 0755 /tmp/zc/zeroclaw /usr/local/bin/zeroclaw \
    && install -m 0755 /tmp/zc/zerocode /usr/local/bin/zerocode \
    && rm -rf /usr/share/zeroclawlabs/web \
    && cp -r /tmp/zc/web /usr/share/zeroclawlabs/web \
    && rm -rf /tmp/zc /tmp/zeroclaw.tar.gz

ENV HOME=/data \
    DATA_DIR=/data \
    ZEROCLAW_DATA_DIR=/data/data \
    ZEROCLAW_CONFIG_DIR=/data/.zeroclaw \
    TMPDIR=/tmp

COPY entrypoint.sh /usr/local/bin/af-entrypoint.sh
RUN chmod +x /usr/local/bin/af-entrypoint.sh

EXPOSE 42617
ENTRYPOINT ["/usr/local/bin/af-entrypoint.sh"]
CMD ["daemon"]
