import { WacrmMcpClient, WacrmApiError } from "@/lib/mcp/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

const READ_TOOLS: ToolDefinition[] = [
  { name: "whoami", description: "Verify the WACRM API key and show the account and granted scopes.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_contacts", description: "List CRM contacts. Supports search, tag, limit (1–100), and cursor pagination.", inputSchema: { type: "object", properties: { search: { type: "string" }, tag: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 }, cursor: { type: "string" } }, additionalProperties: false } },
  { name: "get_contact", description: "Get one contact by contact ID.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
  { name: "list_conversations", description: "List conversations, optionally filtered by status or contact ID. Supports cursor pagination.", inputSchema: { type: "object", properties: { status: { type: "string", enum: ["open", "pending", "closed"] }, contact_id: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 }, cursor: { type: "string" } }, additionalProperties: false } },
  { name: "get_conversation", description: "Get one conversation by conversation ID.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
  { name: "list_messages", description: "List messages in a conversation. Supports cursor pagination.", inputSchema: { type: "object", properties: { conversation_id: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 }, cursor: { type: "string" } }, required: ["conversation_id"], additionalProperties: false } },
  { name: "get_broadcast", description: "Get delivery status and metrics for a broadcast by ID.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
];

const WRITE_TOOLS: ToolDefinition[] = [
  { name: "send_message", description: "Send a real WhatsApp message. Requires WACRM_MCP_ENABLE_WRITES=true and a key with messages:send. Confirm recipient and message content with the user first.", inputSchema: { type: "object", properties: { to: { type: "string", description: "E.164 phone number, including + and country code." }, type: { type: "string", enum: ["text", "template", "image", "video", "document", "audio"] }, text: { type: "string" }, media_url: { type: "string", format: "uri" }, filename: { type: "string" }, template: { type: "object", properties: { name: { type: "string" }, language: { type: "string" }, params: { type: "array", items: { type: "string" } }, }, required: ["name", "language"], additionalProperties: false }, reply_to_message_id: { type: "string" } }, required: ["to"], additionalProperties: false } },
  { name: "create_contact", description: "Create or find a contact by E.164 phone number. Requires WACRM_MCP_ENABLE_WRITES=true and contacts:write.", inputSchema: { type: "object", properties: { phone: { type: "string" }, name: { type: "string" }, email: { type: "string", format: "email" }, company: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["phone"], additionalProperties: false } },
  { name: "update_contact", description: "Update a contact by ID. Requires WACRM_MCP_ENABLE_WRITES=true and contacts:write.", inputSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, email: { type: "string", format: "email" }, company: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["id"], additionalProperties: false } },
];

const BROADCAST_TOOLS: ToolDefinition[] = [
  { name: "send_broadcast", description: "Send a template broadcast to up to 1000 recipients. Requires WACRM_MCP_ENABLE_WRITES=true, WACRM_MCP_ENABLE_BROADCASTS=true, broadcasts:send, and confirm=true. This is a destructive mass-send action.", inputSchema: { type: "object", properties: { name: { type: "string" }, template_name: { type: "string" }, template_language: { type: "string" }, recipients: { type: "array", minItems: 1, maxItems: 1000, items: { type: "object", properties: { to: { type: "string" }, params: { type: "array", items: { type: "string" } } }, required: ["to"], additionalProperties: false } }, confirm: { type: "boolean" } }, required: ["name", "template_name", "template_language", "recipients", "confirm"], additionalProperties: false } },
];

function enabled(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((value ?? "").trim().toLowerCase());
}

function toolsForRequest(): ToolDefinition[] {
  const writes = enabled(process.env.WACRM_MCP_ENABLE_WRITES);
  const broadcasts = writes && enabled(process.env.WACRM_MCP_ENABLE_BROADCASTS);
  return [...READ_TOOLS, ...(writes ? WRITE_TOOLS : []), ...(broadcasts ? BROADCAST_TOOLS : [])];
}

function rpc(id: string | number | null | undefined, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, result }, {
    headers: { "Cache-Control": "no-store", "MCP-Protocol-Version": "2025-06-18", "Access-Control-Allow-Origin": "*" },
  });
}

function rpcError(id: string | number | null | undefined, code: number, message: string, status = 200): Response {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, {
    status,
    headers: { "Cache-Control": "no-store", "MCP-Protocol-Version": "2025-06-18", "Access-Control-Allow-Origin": "*" },
  });
}

function textResult(value: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`'${key}' must be a non-empty string.`);
  return value;
}

async function callTool(client: WacrmClient, name: string, args: Record<string, unknown>) {
  switch (name) {
    case "whoami": return client.me();
    case "list_contacts": return client.listContacts({ search: typeof args.search === "string" ? args.search : undefined, tag: typeof args.tag === "string" ? args.tag : undefined, limit: typeof args.limit === "number" ? args.limit : undefined, cursor: typeof args.cursor === "string" ? args.cursor : undefined });
    case "get_contact": return client.getContact(requiredString(args, "id"));
    case "list_conversations": return client.listConversations({ status: typeof args.status === "string" ? args.status : undefined, contact_id: typeof args.contact_id === "string" ? args.contact_id : undefined, limit: typeof args.limit === "number" ? args.limit : undefined, cursor: typeof args.cursor === "string" ? args.cursor : undefined });
    case "get_conversation": return client.getConversation(requiredString(args, "id"));
    case "list_messages": return client.listConversationMessages(requiredString(args, "conversation_id"), { limit: typeof args.limit === "number" ? args.limit : undefined, cursor: typeof args.cursor === "string" ? args.cursor : undefined });
    case "get_broadcast": return client.getBroadcast(requiredString(args, "id"));
    case "send_message": return client.sendMessage(args);
    case "create_contact": return client.createContact(args);
    case "update_contact": {
      const id = requiredString(args, "id");
      const { id: _id, ...body } = args;
      return client.updateContact(id, body);
    }
    case "send_broadcast": {
      if (args.confirm !== true) throw new Error("Refusing to send: confirm must be true. Confirm the full recipient list and template with the user first.");
      const { confirm: _confirm, ...body } = args;
      return client.sendBroadcast(body);
    }
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) {
    return Response.json({ error: "Missing or invalid WACRM API bearer token." }, {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="wacrm-mcp"', "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
    });
  }

  const accept = request.headers.get("accept") ?? "";
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    return rpcError(null, -32600, "Accept header must include application/json and text/event-stream.", 406);
  }

  let message: JsonRpcRequest;
  try {
    message = await request.json() as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error.");
  }

  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message.id, -32600, "Invalid JSON-RPC request.");
  }

  // MCP notifications do not carry an id and must not produce a JSON-RPC response.
  if (message.id === undefined && message.method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  const token = match[1];
  const client = new WacrmMcpClient(new URL(request.url).origin, token);

  // Validate the key against the CRM on every request; no credentials are persisted.
  try {
    await client.me();
  } catch (error) {
    if (error instanceof WacrmApiError && (error.status === 401 || error.status === 403)) {
      return Response.json({ error: "The WACRM API key is invalid, revoked, or expired." }, {
        status: 401,
        headers: { "WWW-Authenticate": 'Bearer realm="wacrm-mcp"', "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
      });
    }
    return rpcError(message.id, -32603, "Could not validate the WACRM API key. Try again later.", 503);
  }

  if (message.method === "initialize") {
    const requested = message.params?.protocolVersion;
    const supportedVersions = ["2025-03-26", "2025-06-18", "2025-11-25"];
    const protocolVersion = typeof requested === "string" && supportedVersions.includes(requested)
      ? requested
      : "2025-11-25";
    return rpc(message.id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "wacrm", version: "0.1.2" },
      instructions: "WACRM WhatsApp CRM. Read tools are always enabled. Sending messages, editing contacts, and broadcasts are disabled unless the server operator explicitly enables them. Never send a message or broadcast without confirming the recipient(s) and exact content with the user.",
    });
  }

  if (message.method === "ping") return rpc(message.id, {});
  if (message.method === "tools/list") return rpc(message.id, { tools: toolsForRequest() });

  if (message.method === "tools/call") {
    const params = message.params ?? {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
    const tool = toolsForRequest().find((item) => item.name === name);
    if (!tool) return rpc(message.id, { content: [{ type: "text", text: `Tool '${name}' is not enabled or does not exist.` }], isError: true });
    try {
      const result = await callTool(client, name, args);
      return rpc(message.id, textResult(result));
    } catch (error) {
      const messageText = error instanceof WacrmApiError
        ? `WACRM API error [${error.code}]: ${error.message}`
        : error instanceof Error ? error.message : "Unexpected tool error.";
      return rpc(message.id, { content: [{ type: "text", text: messageText }], isError: true });
    }
  }

  return rpcError(message.id, -32601, `Method not found: ${message.method}`);
}

export function GET() {
  return new Response("WACRM MCP endpoint. Use POST with a Streamable HTTP JSON-RPC request.", {
    status: 405,
    headers: { Allow: "POST", "Cache-Control": "no-store" },
  });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: "POST, OPTIONS",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, MCP-Protocol-Version",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}
