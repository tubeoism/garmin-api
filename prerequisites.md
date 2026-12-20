# Prerequisites

Everything installs inside the project (`node_modules/`). Nothing is installed globally;
run tools with `npx` or the npm scripts.

## Tools

| Tool | Version | Check | Notes |
|---|---|---|---|
| Node.js | 22.5 or newer | `node --version` | Tests use Node's built-in `node:sqlite`. |
| npm | 10 or newer | `npm --version` | If `npm install` fails with `Cannot read properties of null (reading 'edgesOut')`, run it as `npx -y npm@11 install`. |
| Git | any recent | `git --version` | |

Project dependencies (from `package.json`, installed by `npm install`):

| Package | Used for |
|---|---|
| `wrangler` | Local dev, D1 migrations, deploy (`npx wrangler ...`) |
| `typescript`, `@cloudflare/workers-types`, `@types/node` | Type checking |
| `vitest` | Tests |

To run `npx wrangler dev` locally, wrangler needs its `workerd` runtime. npm 11 skips install
scripts by default; if `wrangler dev` reports that workerd is missing, allow its install script
with `npm install-scripts approve workerd` and run `npm install` again.

## Accounts and access

| What | Where | Used as |
|---|---|---|
| Garmin Connect account with a Personal API key | Garmin Connect web: Settings > Personal API Key | Worker secret `GARMIN_PERSONAL_API_KEY` |
| Cloudflare account | dash.cloudflare.com | Runs the Worker, D1 database (and optional R2 bucket) |
| `wrangler` signed in to that account | `npx wrangler login` | Creating D1, applying migrations, deploying |

The Garmin key is shown only once, expires after the period you pick (30 to 365 days), and only
one key can be active. Garmin emails you about a week before it expires.

## Secrets

Set secrets only with `npx wrangler secret put <NAME>` (production) or in a local `.dev.vars`
file (copied from `.dev.vars.example`; git ignores it). Never put them in `wrangler.jsonc`,
code, issues or pull requests.

| Secret | Purpose |
|---|---|
| `GARMIN_PERSONAL_API_KEY` | Exchanged for a 24-hour Garmin token on each run |
| `ADMIN_TOKEN` | Bearer token for every route except `/health` (generate a long random value) |
