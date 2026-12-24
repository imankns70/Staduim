# STADIUM — Neon database handoff

## Architecture

STADIUM stores online data in Neon PostgreSQL. Cloudflare Workers and the standalone Node.js service use the limited `stadium_app` role over Neon HTTPS. The Worker reads `DATABASE_URL` and Node.js reads `NEON_APP_DATABASE_URL`. The database owner uses a separate connection for schema migrations. Telegram Serverless is inactive. [Cloudflare deployment](cloudflare-deployment.md) · [Hosting guide](../README.md)

## Initial handoff record

- The project ownership transfer to the owner’s Neon account is confirmed.
- Migration `001_initial.sql` created 14 application tables. The database started empty because there was no live SQLite dataset to copy.
- Before transfer, tests against hosted PostgreSQL verified reads and writes, contest publication, concurrent submission deduplication, scoring, score correction, and the weekly leaderboard. `npm test` and `npm run build` also passed locally.
- The stored application connection failed its post-transfer check at the time of handoff. The deployment checks below can verify the current connection.
- BotFather access was pending during the initial handoff. SQLite supports local tests and the sample-data command.

## Current schema and readiness

The repository includes migrations `001` through `024`. Apply pending migrations with the owner connection via `npm run neon:migrate`. The runner records the checksum of each committed file in `stadium_migrations` and verifies previously recorded checksums on rerun. [Migration runner](../scripts/neonAdmin.js)

Migrations `012` through `019` cover bot notifications, live match data, team and league metadata, the monthly referral quota, prize settings, final settlements, and payout accounts. Migration `020` deletes topic-challenge score events and drops the four topic-challenge tables. Record a Neon recovery point before applying it to an existing database. [Deployment procedure](cloudflare-deployment.md) · [Migration 020](../database/neon/020_remove_topic_challenges.sql)

| Migration | Change |
| --- | --- |
| [021](../database/neon/021_prediction_result_views.sql) | Tracks whether a player has viewed a specific prediction result revision. |
| [022](../database/neon/022_channel_posts.sql) | Stores the channel introduction post, delivery state, and Telegram message ID. |
| [023](../database/neon/023_channel_digest.sql) | Stores morning digest settings and adds indexes for digest queries. |
| [024](../database/neon/024_evening_matches.sql) | Tracks evening match publication by Tehran day and indexes favorite lookups. |

## Repository map

| Path | Purpose |
| --- | --- |
| `src/` | React and TypeScript Mini App |
| `tgcloud/endpoints/` | Mini App endpoints and connection probes |
| `tgcloud/lib/storage.js` | Resolves the runtime database adapter |
| `server/sdk.js` | Standalone adapter for Neon HTTPS and the Telegram Bot API |
| `tgcloud/lib/neon.js` | Parameterized PostgreSQL queries over Neon HTTPS |
| `database/neon/` | Versioned PostgreSQL schema and migrations |
| `scripts/neonAdmin.js` | Applies and tracks versioned migrations |
| `scripts/neonAppRole.js` | Creates the limited application role on a fresh setup |
| `scripts/sqliteSchema.js` | Local SQLite schema for fixtures and tests |

## Connect the active host

1. Open the claimed project in Neon Console. In **SQL Editor**, run `SELECT current_database(), current_user;` to verify your direct access. For migrations, use the current owner connection locally via `DATABASE_URL` or `.neon/database-url`.
2. Obtain a working connection string for the limited `stadium_app` role from the claimed project. If needed, reset its password from a Neon owner session and update the saved application connection. Supply it locally via `NEON_APP_DATABASE_URL` or `.neon/app-database-url`. Keep both connection strings in local secret storage. The `.neon/` directory is ignored by Git.
3. Configure the limited-role connection on the target host and check `/healthz` and `/readyz`. The current Worker checks read access to its job table and the tables introduced in `021` through `024`. Production releases use `npm run neon:migrate -- --online`. If pending migrations require a planned release, follow the maintenance procedure for that environment. [Cloudflare deployment](cloudflare-deployment.md#migration-in-production) · [Standalone hosting](../README.md#استقرار-در-تلگرام)
4. Open the `?probe=1` diagnostic from inside the configured Telegram Mini App and verify authenticated reading, writing, and a repeated write after reopening.

Put future schema changes in new numbered SQL files under `database/neon/` and apply them with `npm run neon:migrate`. Keep applied migrations immutable and grant the limited role the permissions each change requires. Use `npm run neon:app-role` to initialize the application role on a fresh installation.
