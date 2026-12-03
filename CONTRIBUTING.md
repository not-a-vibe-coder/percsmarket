# Contributing

Read [`CLAUDE.md`](./CLAUDE.md) first, then [`OVERVIEW.md`](./OVERVIEW.md) and [`BACKEND.md`](./BACKEND.md). `BACKEND.md` is the source of truth; if a change contradicts it, raise it before implementing.

## Ownership

| Area | Path |
|---|---|
| Frontend | `app/` |
| SDK math (mirrors `programs/percsmarket/src/math`) | `packages/sdk/` |
| On-chain program | `programs/percsmarket/` |
| Services | `services/` |

Any change to `programs/percsmarket/src/math/*` must land with the matching change in `packages/sdk/src/math/*` in the same commit.

## Workflow

- One coherent feature or fix per commit, conventional prefixes with a scope: `feat(perps): decay-based IM/MM`, `fix(amm): round sell output down`.
- Run `bun run check` before pushing.
- Never commit `.env*`, keypairs or the verifier signing key.
