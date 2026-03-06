import { afterEach, describe, expect, it, vi } from "vitest";
import { invokeLLM } from "./_core/llm";

describe("invokeLLM external abort", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("cancels request when runtime signal aborts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_, init?: RequestInit) => {
        return new Promise<Response>((_, reject) => {
          const signal = init?.signal as AbortSignal | undefined;
          if (!signal) {
            reject(new Error("missing signal"));
            return;
          }

          const rejectAbort = () => {
            const abortError = new Error("Aborted");
            (abortError as Error & { name: string }).name = "AbortError";
            reject(abortError);
          };

          if (signal.aborted) {
            rejectAbort();
            return;
          }
          signal.addEventListener("abort", rejectAbort, { once: true });
        });
      })
    );

    const externalAbort = new AbortController();
    const pending = invokeLLM({
      messages: [{ role: "user", content: "ping" }],
      maxTokens: 16,
      runtimeConfig: {
        apiUrl: "https://example.com/v1",
        apiKey: "test-key",
        model: "test-model",
        signal: externalAbort.signal,
        timeoutMs: 30_000,
      },
    });

    externalAbort.abort();
    await expect(pending).rejects.toThrow("LLM invoke aborted");
  });

  it("aborts even if runtime signal is already aborted before invoke", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_, init?: RequestInit) => {
        return new Promise<Response>((_, reject) => {
          const signal = init?.signal as AbortSignal | undefined;
          if (!signal) {
            reject(new Error("missing signal"));
            return;
          }
          if (!signal.aborted) {
            reject(new Error("expected aborted signal"));
            return;
          }
          const abortError = new Error("Aborted");
          (abortError as Error & { name: string }).name = "AbortError";
          reject(abortError);
        });
      })
    );

    const externalAbort = new AbortController();
    externalAbort.abort();

    await expect(
      invokeLLM({
        messages: [{ role: "user", content: "ping" }],
        maxTokens: 16,
        runtimeConfig: {
          apiUrl: "https://example.com/v1",
          apiKey: "test-key",
          model: "test-model",
          signal: externalAbort.signal,
          timeoutMs: 30_000,
        },
      })
    ).rejects.toThrow("LLM invoke aborted");
  });
});
