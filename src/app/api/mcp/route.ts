import { handleMcpRequest } from '../../../../mcp-server/dist/http.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = handleMcpRequest;
export const OPTIONS = handleMcpRequest;
export const GET = handleMcpRequest;
export const DELETE = handleMcpRequest;
