export class WacrmApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WacrmApiError";
  }
}

type ApiEnvelope<T> = {
  data: T;
  meta?: { next_cursor: string | null };
};

export class WacrmMcpClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async request<T>(
    method: string,
    path: string,
    options: {
      query?: Record<string, string | number | undefined>;
      body?: unknown;
    } = {},
  ): Promise<ApiEnvelope<T>> {
    const url = new URL(`/api/v1${path}`, this.baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }

    const headers = new Headers({
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    });
    if (options.body !== undefined) headers.set("Content-Type", "application/json");

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: "no-store",
      });
    } catch (error) {
      throw new WacrmApiError(0, "network_error", `Could not reach WACRM API: ${error instanceof Error ? error.message : "network error"}`);
    }

    const raw = await response.text();
    let payload: unknown = null;
    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        if (!response.ok) throw new WacrmApiError(response.status, "internal", raw.slice(0, 400));
      }
    }

    if (!response.ok) {
      const envelope = payload as { error?: { code?: string; message?: string } } | null;
      throw new WacrmApiError(
        response.status,
        envelope?.error?.code ?? "internal",
        envelope?.error?.message ?? `WACRM API returned HTTP ${response.status}`,
      );
    }

    return payload as ApiEnvelope<T>;
  }

  me() {
    return this.request("GET", "/me");
  }

  sendMessage(body: unknown) {
    return this.request("POST", "/messages", { body });
  }

  listContacts(query: { limit?: number; cursor?: string; search?: string; tag?: string }) {
    return this.request("GET", "/contacts", { query });
  }

  getContact(id: string) {
    return this.request("GET", `/contacts/${encodeURIComponent(id)}`);
  }

  createContact(body: unknown) {
    return this.request("POST", "/contacts", { body });
  }

  updateContact(id: string, body: unknown) {
    return this.request("PATCH", `/contacts/${encodeURIComponent(id)}`, { body });
  }

  listConversations(query: { limit?: number; cursor?: string; status?: string; contact_id?: string }) {
    return this.request("GET", "/conversations", { query });
  }

  getConversation(id: string) {
    return this.request("GET", `/conversations/${encodeURIComponent(id)}`);
  }

  listConversationMessages(id: string, query: { limit?: number; cursor?: string }) {
    return this.request("GET", `/conversations/${encodeURIComponent(id)}/messages`, { query });
  }

  sendBroadcast(body: unknown) {
    return this.request("POST", "/broadcasts", { body });
  }

  getBroadcast(id: string) {
    return this.request("GET", `/broadcasts/${encodeURIComponent(id)}`);
  }
}
