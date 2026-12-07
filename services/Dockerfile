FROM oven/bun:1

WORKDIR /workspace
COPY --chown=bun:bun . .
RUN bun install --frozen-lockfile --production

ARG SERVICE
ENV SERVICE=${SERVICE} NODE_ENV=production
USER bun
CMD ["sh", "-c", "bun --filter @percsmarket/${SERVICE} start"]
