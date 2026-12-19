# Coolify OAuth2 & MCP Enterprise Gateway

A production-ready OAuth2 authorization server and Model Context Protocol (MCP) / REST API gateway for Coolify.

## Key Capabilities

- **OAuth2-Only Enforcement**: Proxies `/mcp` and `/api/*` strictly behind OAuth2 bearer validation and per-method scope policies. Returns HTTP `503` when unconfigured and HTTP `502` when the upstream Coolify instance is unreachable.
- **RS256 JWT Signing & JWKS Rotation**: Access tokens are issued as `RS256` JWTs signed by a persisted RSA-2048 keypair. Rotate keys in **Settings** with a configurable grace window (1–168 hours) so active tokens stay valid while the old private key is discarded immediately.
- **Standards Discovery**:
  - `/.well-known/oauth-authorization-server` (RFC 8414)
  - `/.well-known/openid-configuration` (OIDC Discovery)
  - `/.well-known/jwks.json` (Public RSA JWKS)
  - `/.well-known/oauth-protected-resource/mcp` (RFC 9728)
- **Runtime Guardrails**:
  - Per-client rate limiting (gateway default in Settings, optional per-client override) returning HTTP `429` with `Retry-After` and `X-RateLimit-*` headers.
  - Configurable CORS origin allowlist (HTTPS or `localhost` only; wildcards are rejected).
  - Security webhook alerts with automatic retry on transient failures and masked delivery history.
  - Client lifecycle controls (`active`, `paused`, `quarantined`), read-only safety mode, and MCP tool allowlists.
- **Bilingual Console & Theme Support**: Full Arabic (`RTL`) and English (`LTR`) UI with light and dark mode toggles.

## First-Time Setup

A fresh deployment starts with **zero seeded demo clients, servers, or applications**.

1. Deploy with a persistent Docker volume mounted at `/data` (e.g., `coolify-oauth2-data:/data`).
2. Open `/setup` (the root page redirects there until initialized).
3. Enter your upstream Coolify URL and API Bearer token, and create an 8-digit approval access key.
4. Unlock the console with your 8-digit key, register your OAuth2 clients (ChatGPT, Claude Desktop, Cursor, or custom connectors), and run the **ChatGPT & MCP Conformance Checker** on the Overview page.

## Persistent Storage & Backups

- All OAuth2 clients, issued tokens, revocation/replay identifiers, audit logs, webhook delivery history, upstream config, approval key hash, signing secret, and RSA-2048 JWKS key material are stored in SQLite encrypted with AES-256-GCM.
- The encryption key file lives beside the database (`/data/oauth.sqlite.key` by default) with restrictive permissions.
- **Back up both `oauth.sqlite` and `oauth.sqlite.key` together.** Losing the key file makes the encrypted database unrecoverable.
- Set `SQLITE_PATH` to customize the database file path (default `/data/oauth.sqlite`).

## Docker Deployment

```bash
docker compose up -d --build
```

The provided `docker-compose.yml` exposes port `3000` on the internal Docker network (behind your reverse proxy / Coolify TLS terminator) and persists state in the named volume `coolify-oauth2-data:/data`.

Set `APP_URL` to your canonical public HTTPS URL (e.g., `https://gateway.yourdomain.com`) so discovery metadata, JWT `iss` / `aud` claims, and RFC 9728 `resource_metadata` URLs match your deployment origin.

The container `HEALTHCHECK` probes `/.well-known/oauth-authorization-server` on `127.0.0.1:3000`.
