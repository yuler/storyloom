import {
  StoryloomApiError,
  StoryloomHttpClient,
  type FetchLike,
} from "@storyloom/shared";

export interface CliRuntime {
  apiUrl: string;
  forceJson: boolean;
  yes: boolean;
  dryRun: boolean;
  isTTY: boolean;
  isInputTTY?: boolean;
  fetchImpl: typeof fetch;
  writeOut: (text: string) => void;
  writeErr: (text: string) => void;
  readStdin: () => Promise<string>;
  promptConfirm: (message: string) => Promise<boolean>;
}

/** Thrown internally when `--dry-run` emits a preview summary and exits 0. */
export class DryRunAbort extends Error {
  constructor() {
    super("Dry run completed");
    this.name = "DryRunAbort";
  }
}

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "CliError";
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly http: StoryloomHttpClient;

  constructor(baseUrl: string, fetchImpl: FetchLike = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.http = new StoryloomHttpClient(this.baseUrl, fetchImpl);
  }

  private translateError(err: unknown): never {
    if (err instanceof StoryloomApiError) {
      if (err.isNetworkError) {
        throw new CliError(
          `Cannot reach Storyloom API at ${this.baseUrl} (${err.message}). Start the API server with: mise run api:dev`,
          2
        );
      }
      throw new CliError(`API ${err.status}: ${err.message}`, 1, {
        status: err.status,
        ...(err.code ? { code: err.code } : {}),
        body: err.body ?? err.message,
      });
    }
    throw err;
  }

  async request<T>(path: string, init?: RequestInit): Promise<T> {
    try {
      return await this.http.request<T>(path, init);
    } catch (err) {
      this.translateError(err);
    }
  }

  async requestBytes(
    path: string
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    try {
      return await this.http.requestBytes(path);
    } catch (err) {
      this.translateError(err);
    }
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "GET" });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  postForm<T>(path: string, form: FormData): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      body: form,
    });
  }
}
