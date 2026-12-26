import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { WacrmClient } from '../src/client.js';
import { registerTools } from '../src/tools/index.js';
import type { Config } from '../src/config.js';

type RequestWithBody = IncomingMessage & { body?: unknown };
type VercelResponse = ServerResponse & {
  status(code: number): VercelResponse;
  json(body: unknown): void;
};

// Keep Vercel's body parser disabled: the MCP transport consumes the raw
// request stream and validates the JSON-RPC payload itself.
export const config = { api: { bodyParser: false } };

export default async function handler(req: RequestWithBody, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const origin = req.headers.origin;
  const allowedOrigins = new Set(
    (process.env.MCP_ALLOWED_ORIGINS ?? 'https://chatgpt.com,https://chat.openai.com')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }

  const authorization = req.headers.authorization ?? '';
  const match = /^Bearer (wacrm_live_[A-Za-z0-9_-]+)$/i.exec(authorization);
  if (!match) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="WACRM MCP"');
    return res.status(401).json({ error: 'Provide your WACRM API key as a Bearer token.' });
  }

  const baseUrl = process.env.WACRM_BASE_URL?.replace(/\/+$/, '');
  if (!baseUrl || !/^https:\/\//i.test(baseUrl)) {
    return res.status(503).json({ error: 'WACRM_BASE_URL must be configured as an HTTPS URL.' });
  }

  const appConfig: Config = {
    baseUrl,
    apiKey: match[1],
    enableWrites: process.env.WACRM_ENABLE_WRITES === 'true',
    enableBroadcasts: false,
  };

  const server = new McpServer({ name: 'shree-radhe-krishna-wacrm', version: '1.0.0' });
  registerTools(server, new WacrmClient(appConfig), appConfig);

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    console.error('WACRM MCP request failed:', error);
    if (!res.headersSent) res.status(500).json({ error: 'MCP request failed.' });
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
