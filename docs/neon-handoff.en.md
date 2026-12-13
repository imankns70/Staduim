# STADIUM — Neon database handoff

## Architecture

Use Neon PostgreSQL as STADIUM’s online database so the project owner can query and manage data outside Telegram. Keep the Persian, RTL React and TypeScript Mini App hosted on Telegram Serverless. Players submit answers inside the Mini App, and the Telegram channel publishes announcements and results.

JavaScript endpoints on Telegram Serverless use the Telegram-verified `ctx.initData.user.id` and connect to Neon over HTTPS with the limited `stadium_app` role. The owner uses Neon Console SQL Editor or obtains a separate connection string from **Connect** for tools such as DBeaver or `psql`. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app)

## Current status

- The project ownership transfer to the owner’s Neon account is confirmed.
- Migration `001_initial.sql` created 14 application tables. The database started empty because there was no live SQLite dataset to copy.
- Before transfer, tests against hosted PostgreSQL verified reads and writes, contest publication, concurrent submission deduplication, scoring, score correction, and the weekly leaderboard. `npm test` and `npm run build` also passed locally.
- The stored application connection failed its post-transfer check. Refresh the connection for `stadium_app` using the claimed Neon project and verify it before deploying.
- Telegram’s in-app authentication and the live connection from Telegram Serverless are pending BotFather access. SQLite supports local tests and the sample-data command.

## Repository map

| Path | Purpose |
| --- | --- |
| `src/` | React and TypeScript Mini App |
| `tgcloud/endpoints/` | Mini App endpoints and connection probes |
| `tgcloud/lib/storage.js` | Reads the application connection from Telegram KV |
| `tgcloud/lib/neon.js` | Parameterized PostgreSQL queries over Neon HTTPS |
| `database/neon/001_initial.sql` | Initial PostgreSQL schema |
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
