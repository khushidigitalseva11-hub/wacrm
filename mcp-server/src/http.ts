import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { WacrmClient } from './client.js';
import { registerTools } from './tools/index.js';
import type { Config } from './config.js';

const DEFAULT_ALLOWED_ORIGINS = ['https://chatgpt.com', 'https://chat.openai.com'];

function allowedOrigins(): Set<string> {
  return new Set(
    (process.env.MCP_ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGINS.join(','))
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function withCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  headers.set('Vary', 'Origin');
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, Accept, MCP-Protocol-Version, Last-Event-ID',
    );
    headers.set('Access-Control-Expose-Headers', 'MCP-Protocol-Version');
    headers.set('Access-Control-Max-Age', '86400');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonError(status: number, message: string, origin: string | null): Response {
  return withCors(
    Response.json({ error: message }, {
      status,
      headers: status === 401
        ? { 'WWW-Authenticate': 'Bearer realm="WACRM MCP"' }
        : undefined,
    }),
    origin,
  );
}

/**
 * Stateless Streamable HTTP MCP endpoint for the existing WACRM Next.js app.
 * The caller supplies its own WACRM API key as a Bearer token. The same key
 * is forwarded to /api/v1, where WACRM validates its hash, account and scopes.
 * This endpoint deliberately exposes read-only tools only.
 */
export async function handleMcpRequest(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigins().has(origin)) {
    return jsonError(403, 'Origin not allowed.', null);
  }

  if (request.method === 'OPTIONS') {
    return withCors(new Response(null, { status: 204 }), origin);
  }

  if (request.method !== 'POST') {
    return withCors(
      new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS' } }),
      origin,
    );
  }

  const authorization = request.headers.get('authorization') ?? '';
  const match = /^Bearer (wacrm_live_[A-Za-z0-9_-]+)$/i.exec(authorization);
  if (!match) {
    return jsonError(401, 'Provide your WACRM API key as a Bearer token.', origin);
  }

  const config: Config = {
    // Use the same deployment origin so MCP calls reach this app's public API.
    baseUrl: new URL(request.url).origin,
    apiKey: match[1],
    enableWrites: false,
    enableBroadcasts: false,
  };

  const server = new McpServer({
    name: 'shree-radhe-krishna-wacrm',
    version: '1.0.0',
  });
  registerTools(server, new WacrmClient(config), config);

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    return withCors(response, origin);
  } catch (error) {
    console.error('[wacrm-mcp] request failed:', error);
    return jsonError(500, 'MCP request failed.', origin);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
