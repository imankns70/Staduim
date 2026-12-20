# STADIUM — Neon database handoff

## Architecture

STADIUM stores online data in Neon PostgreSQL. The Persian RTL Mini App and its API run on Telegram Serverless or on the standalone Node.js Docker service. Both runtimes use the limited `stadium_app` role over Neon HTTPS. Telegram Serverless reads the connection string from private KV. The Docker service reads `NEON_APP_DATABASE_URL` from its environment. [Hosting guide](../README.md)

JavaScript endpoints on Telegram Serverless use the Telegram-verified `ctx.initData.user.id` and connect to Neon over HTTPS with the limited `stadium_app` role. The owner uses Neon Console SQL Editor or obtains a separate connection string from **Connect** for tools such as DBeaver or `psql`. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app)

## Initial handoff record

- The project ownership transfer to the owner’s Neon account is confirmed.
- Migration `001_initial.sql` created 14 application tables. The database started empty because there was no live SQLite dataset to copy.
- Before transfer, tests against hosted PostgreSQL verified reads and writes, contest publication, concurrent submission deduplication, scoring, score correction, and the weekly leaderboard. `npm test` and `npm run build` also passed locally.
- The stored application connection failed its post-transfer check at the time of handoff. The deployment checks below can verify the current connection.
- BotFather access was pending during the initial handoff. SQLite supports local tests and the sample-data command.

## Current schema and readiness

The repository includes migrations `001` through `007`. Apply pending migrations with the owner connection via `npm run neon:migrate`. Migration `007` adds `daily_channel_publications`. Daily channel publication requires `stadium_app` to have `SELECT`, `INSERT`, and `UPDATE` on that table. Migration `007` and the role bootstrap currently omit those grants. Verify the privileges before enabling publication.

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
| `scripts/configureTelegramNeon.js` | Tests application access from Telegram and saves the connection in KV |
| `scripts/sqliteSchema.js` | Local SQLite schema for fixtures and tests |

## Finish connecting the existing bot

1. Open the claimed project in Neon Console. In **SQL Editor**, run `SELECT current_database(), current_user;` to verify your direct access. For migrations, use the current owner connection locally via `DATABASE_URL` or `.neon/database-url`.
2. Obtain a working connection string for the limited `stadium_app` role from the claimed project. If needed, reset its password from a Neon owner session and update the saved application connection. Supply it locally via `NEON_APP_DATABASE_URL` or `.neon/app-database-url`. Keep both connection strings in local secret storage. The `.neon/` directory is ignored by Git.
3. Once BotFather enables Serverless for the bot, use its **CLI Access** credential and run the commands below from the repository root. `neon:configure-telegram` verifies the database from the Telegram runtime before saving the connection there. [Telegram Serverless CLI](https://core.telegram.org/bots/serverless/#cli-reference)

   ```sh
   npm run tgcloud -- login
   npm run neon:configure-telegram
   npm run deploy
   ```

4. Configure the deployment URL as the bot’s **Main Mini App**. Open the `?probe=1` diagnostic from inside the bot’s Mini App and verify authenticated reading, writing, and a repeated write after reopening. Use the probe results to confirm the live integration. [Telegram Main Mini App setup](https://core.telegram.org/bots/webapps#launching-the-main-mini-app)

Put future schema changes in new numbered SQL files under `database/neon/` and apply them with `npm run neon:migrate`. Keep applied migrations immutable and grant the limited role the permissions each change requires. Use `npm run neon:app-role` to initialize the application role on a fresh installation.
