import { describe, expect, test } from "bun:test";
import {
  parseApiErrorResponse,
  StoryloomApiError,
  StoryloomHttpClient,
} from "./httpClient";

describe("StoryloomHttpClient & parseApiErrorResponse", () => {
  test("parses structured JSON API errors with code and details", async () => {
    const res = new Response(
      JSON.stringify({
        error: "Shot not found",
        code: "NOT_FOUND",
        details: { shotId: "sht_missing" },
      }),
      { status: 404, headers: { "Content-Type": "application/json" } }
    );
    const parsed = await parseApiErrorResponse(res);
    expect(parsed.message).toBe("Shot not found");
    expect(parsed.code).toBe("NOT_FOUND");
    expect(parsed.details).toEqual({ shotId: "sht_missing" });
  });

  test("falls back to plain text or HTTP status on non-JSON errors", async () => {
    const textRes = new Response("Bad Gateway", { status: 502 });
    expect(await parseApiErrorResponse(textRes)).toEqual({
      message: "Bad Gateway",
      body: "Bad Gateway",
    });

    const emptyRes = new Response("", { status: 500 });
    expect(await parseApiErrorResponse(emptyRes)).toEqual({
      message: "HTTP 500",
    });
  });

  test("wraps network failures as StoryloomApiError with isNetworkError=true", async () => {
    const client = new StoryloomHttpClient("http://127.0.0.1:17321/", async () => {
      throw new TypeError("fetch failed");
    });

    try {
      await client.get("/api/health");
      throw new Error("Expected network error");
    } catch (err) {
      expect(err).toBeInstanceOf(StoryloomApiError);
      const apiErr = err as StoryloomApiError;
      expect(apiErr.isNetworkError).toBe(true);
      expect(apiErr.status).toBe(0);
      expect(apiErr.message).toBe("fetch failed");
    }
  });

  test("supports JSON methods, postForm, and requestBytes", async () => {
    const calls: Array<{ url: string; method: string; contentType: string | null }> = [];
    const client = new StoryloomHttpClient(
      "http://127.0.0.1:17321/",
      async (input, init) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        calls.push({
          url,
          method: init?.method ?? "GET",
          contentType: headers.get("content-type"),
        });
        if (url.endsWith("/bundle")) {
          return new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { "Content-Type": "application/zip" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    );

    expect(await client.get<{ ok: boolean }>("/api/health")).toEqual({ ok: true });
    expect(await client.post<{ ok: boolean }>("/api/test", { a: 1 })).toEqual({ ok: true });
    expect(await client.put<{ ok: boolean }>("/api/test", { a: 2 })).toEqual({ ok: true });
    expect(await client.patch<{ ok: boolean }>("/api/test", { a: 3 })).toEqual({ ok: true });
    expect(await client.delete<{ ok: boolean }>("/api/test")).toEqual({ ok: true });

    const form = new FormData();
    form.append("label", "img");
    expect(await client.postForm<{ ok: boolean }>("/api/upload", form)).toEqual({
      ok: true,
    });

    const bin = await client.requestBytes("/api/episodes/ep_1/bundle");
    expect(bin.contentType).toBe("application/zip");
    expect([...bin.bytes]).toEqual([1, 2, 3]);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET http://127.0.0.1:17321/api/health",
      "POST http://127.0.0.1:17321/api/test",
      "PUT http://127.0.0.1:17321/api/test",
      "PATCH http://127.0.0.1:17321/api/test",
      "DELETE http://127.0.0.1:17321/api/test",
      "POST http://127.0.0.1:17321/api/upload",
      "GET http://127.0.0.1:17321/api/episodes/ep_1/bundle",
    ]);
  });
});
