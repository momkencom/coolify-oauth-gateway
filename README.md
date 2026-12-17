# Coolify OAuth2 Gateway

An OAuth2 authorization gateway and MCP proxy for Coolify.

## First-time setup

1. Deploy the application with the persistent Docker volume `coolify-oauth2-data:/data`.
2. Open `/setup` (the root page redirects there when the gateway is not initialized).
3. Select Coolify API or MCP server, enter the upstream URL and API token, and create an 8-digit approval key.
4. The setup screen supports Arabic (RTL) and English (LTR). Arabic is the default.
5. After setup, unlock the administration workspace with the approval key and register OAuth clients.

## Persistent storage and secrets

- OAuth clients, client secrets, issued token records, revoked/consumed token identifiers, gateway settings, approval-key hash, and signing secret are persisted in SQLite.
- The SQLite state payload is encrypted with AES-256-GCM.
- The encryption key is stored in a separate `/data/oauth.sqlite.key` file with restrictive filesystem permissions.
- Mount `/data` as a persistent volume. Back up both `oauth.sqlite` and `oauth.sqlite.key` together. Losing the key makes the encrypted database unrecoverable.
- Upstream credentials and the approval key are configured in the setup UI; they are no longer required as environment variables.
- `SQLITE_PATH` may be set to a different persistent path. The default is `/data/oauth.sqlite`.

## Docker

The included Compose file exposes port 3000 to the Coolify network and does not publish it on the host. It mounts the named volume `coolify-oauth2-data` at `/data`.

## OAuth client

The ChatGPT connector public client is seeded with PKCE and its ChatGPT redirect URI. Additional clients can be registered from the administration workspace. Public clients must use Authorization Code + PKCE.

## Operational notes

- Do not delete the named volume during redeployment.
- Before upgrading an existing in-memory deployment, export or record any custom OAuth clients and credentials from the currently running administration workspace. The previous in-memory store cannot be read by the new SQLite build after its process exits.
- The first-run setup and OAuth consent screens support Arabic (RTL) and English (LTR). The consent screen honors the OAuth `ui_locales` parameter and includes a language switch. The administration workspace is currently English; full Arabic localization of the administration dashboard remains a follow-up.
