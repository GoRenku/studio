# Renku cloud sandbox. Build context: release/sandbox-image, assembled by
# `pnpm --filter @gorenku/studio-sandbox image:context`. Cloudflare runs linux/amd64.
FROM debian:bookworm-slim@sha256:c67e92c8099ba22853ab4cfda7cfb494d253d6012ca82dee98ba8976772af018

# fuse3, s3fs and fuse-overlayfs put the project folders together: saved files
# read from storage on first use, with the changes of this wake on top.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates ffmpeg fuse3 s3fs fuse-overlayfs \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 1000 renku

COPY node /opt/renku/runtime/node
COPY app /opt/renku/app
COPY skills /opt/renku/skills
RUN ln -s /opt/renku/app/node_modules/@gorenku/studio-cli/dist/cli.js /usr/local/bin/renku

ENV PATH=/opt/renku/runtime/node/bin:$PATH \
  NODE_ENV=production \
  RENKU_TELEMETRY_DISABLED=1 \
  RENKU_SKILLS_ROOT=/opt/renku/skills

# Starts as root only to mount the project folders; the sandbox process then
# switches to renku before restoring or starting any server.
WORKDIR /home/renku
EXPOSE 5173 5180 5190
CMD ["node", "/opt/renku/app/dist/main.js"]
