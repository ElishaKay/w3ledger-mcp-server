/**
 * HTTP client for calling existing Rolledge API Gateway endpoints.
 *
 * The MCP server delegates actual work to the existing Lambda functions
 * via their API Gateway routes. This keeps the MCP server thin — it only
 * translates MCP tool calls into HTTP requests.
 */

const DEFAULT_BASE_URL = 'https://x4l9u581j4.execute-api.us-east-1.amazonaws.com/codingdev';

export interface RolledgeClientConfig {
    baseUrl: string;
    apiKey?: string;     // optional API key for auth
    timeoutMs?: number;
}

export class RolledgeClient {
    private baseUrl: string;
    private apiKey?: string;
    private timeoutMs: number;

    constructor(config?: Partial<RolledgeClientConfig>) {
        this.baseUrl = config?.baseUrl || process.env.ROLLEDGE_API_URL || DEFAULT_BASE_URL;
        this.apiKey = config?.apiKey || process.env.ROLLEDGE_API_KEY;
        this.timeoutMs = config?.timeoutMs || 15_000;

        // Strip trailing slash
        if (this.baseUrl.endsWith('/')) {
            this.baseUrl = this.baseUrl.slice(0, -1);
        }
    }

    /**
     * POST to a Rolledge API endpoint.
     */
    async post(path: string, body: Record<string, unknown>): Promise<RolledgeResponse> {
        const url = `${this.baseUrl}${path}`;
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
        };
        if (this.apiKey) {
            headers['x-api-key'] = this.apiKey;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const res = await fetch(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            const text = await res.text();
            let data: unknown;
            try {
                data = JSON.parse(text);
            } catch {
                data = { rawResponse: text };
            }

            return {
                ok: res.ok,
                status: res.status,
                data: data as Record<string, unknown>,
            };
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            return {
                ok: false,
                status: 0,
                data: { error: `Request failed: ${message}` },
            };
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * GET with query parameters.
     */
    async get(path: string, params: Record<string, string>): Promise<RolledgeResponse> {
        const query = new URLSearchParams(params).toString();
        const url = `${this.baseUrl}${path}?${query}`;
        const headers: Record<string, string> = {};
        if (this.apiKey) {
            headers['x-api-key'] = this.apiKey;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const res = await fetch(url, {
                method: 'GET',
                headers,
                signal: controller.signal,
            });

            const text = await res.text();
            let data: unknown;
            try {
                data = JSON.parse(text);
            } catch {
                data = { rawResponse: text };
            }

            return {
                ok: res.ok,
                status: res.status,
                data: data as Record<string, unknown>,
            };
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            return {
                ok: false,
                status: 0,
                data: { error: `Request failed: ${message}` },
            };
        } finally {
            clearTimeout(timer);
        }
    }
}

export interface RolledgeResponse {
    ok: boolean;
    status: number;
    data: Record<string, unknown>;
}
