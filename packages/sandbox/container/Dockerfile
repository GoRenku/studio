# Renku cloud sandbox. Build context: release/sandbox-image, assembled by
# `pnpm --filter @gorenku/studio-sandbox image:context`. Cloudflare runs linux/amd64.
FROM debian:bookworm-slim@sha256:c67e92c8099ba22853ab4cfda7cfb494d253d6012ca82dee98ba8976772af018

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates ffmpeg \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 1000 renku

COPY node /opt/renku/runtime/node
COPY app /opt/renku/app
COPY skills /opt/renku/skills
RUN ln -s /opt/renku/app/node_modules/@gorenku/studio-cli/dist/cli.js /usr/local/bin/renku

ENV PATH=/opt/renku/runtime/node/bin:$PATH \
  NODE_ENV=production \
  RENKU_TELEMETRY_DISABLED=1 \
  RENKU_SKILLS_ROOT=/opt/renku/skills \
  RENKU_SAMPLE_FILM_SOURCE=http://downloads.renku.internal/sample-film

USER renku
WORKDIR /home/renku
EXPOSE 5173 5180 5190
CMD ["node", "/opt/renku/app/dist/main.js"]
