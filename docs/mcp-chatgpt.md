# ChatGPT / remote MCP connection

The WACRM app exposes a stateless, authenticated MCP endpoint at:

`https://<your-wacrm-domain>/api/mcp`

It uses Streamable HTTP with JSON-RPC over HTTPS. The endpoint is implemented in
`src/app/api/mcp/route.ts` and reuses the existing WACRM public API client.

## Authentication

Create an API key in the CRM dashboard under **Settings → API keys → New API key**.
The full key is shown once. For the initial connection, grant only the read scopes:

- `contacts:read`
- `conversations:read`
- `messages:read`

The MCP endpoint accepts the API key as an HTTP bearer token. It validates the
key against `GET /api/v1/me` on every request; it does not persist the key and
does not require a second MCP secret.

Configure your MCP client with:

- URL: `https://<your-wacrm-domain>/api/mcp`
- Authorization: `Bearer <your-wacrm-api-key>`

Do not paste the key into source code, a public issue, or a browser URL. If it is
exposed, revoke it in **Settings → API keys** and create a replacement.

## Tools

Read-only tools are available by default:

- `whoami`
- `list_contacts`, `get_contact`
- `list_conversations`, `get_conversation`
- `list_messages`
- `get_broadcast`

Writes are disabled unless the Vercel project explicitly sets
`WACRM_MCP_ENABLE_WRITES=true`. That exposes `send_message`,
`create_contact`, and `update_contact`; the API key must also carry the
matching write scopes.

Mass broadcasts are separately disabled unless both
`WACRM_MCP_ENABLE_WRITES=true` and
`WACRM_MCP_ENABLE_BROADCASTS=true` are set. The API key must also have
`broadcasts:send`, and the tool requires `confirm=true`.

Keep both environment flags off for the first connection and verify read access
before enabling any write capability.

## Deployment notes

This endpoint is stateless for serverless hosting: every POST creates a fresh
MCP server context and no session state is stored between requests. The API key
is checked by the existing public API, so account isolation, scope enforcement,
and the public API's rate limits remain in effect.

The endpoint is POST-only for MCP requests. GET and DELETE return 405; OPTIONS
supports browser preflight. It does not expose a standalone server-sent-events
stream or server-initiated notifications.

## Smoke test

After deploying, send an MCP `initialize` request with:

- `Content-Type: application/json`
- `Accept: application/json, text/event-stream`
- `Authorization: Bearer <your-wacrm-api-key>`

Then send `notifications/initialized` and `tools/list`. The response to
`tools/list` should contain the read-only tools listed above.
