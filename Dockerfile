# One Render web service: indexer API, verifier, faucet and keeper (services/api).
FROM oven/bun:1
WORKDIR /workspace
COPY --chown=bun:bun . .
RUN bun install --frozen-lockfile --production
ENV NODE_ENV=production
USER bun
EXPOSE 8787
CMD ["bun", "services/api/src/main.ts"]
