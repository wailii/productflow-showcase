import { describe, expect, it } from "vitest";
import {
  abortConversationRequest,
  buildConversationAbortKey,
  registerConversationAbortController,
  releaseConversationAbortController,
} from "./_core/requestAbort";

describe("request abort controller registry", () => {
  it("builds a deterministic abort key", () => {
    const key = buildConversationAbortKey({
      userId: 42,
      projectId: 7,
      stepNumber: 2,
      requestId: "req_test_001",
    });

    expect(key).toBe("42:7:2:req_test_001");
  });

  it("aborts and releases a registered request", () => {
    const key = buildConversationAbortKey({
      userId: 1,
      projectId: 10,
      stepNumber: 3,
      requestId: "abort_case_1",
    });
    const controller = new AbortController();

    const registered = registerConversationAbortController(key, controller);

    expect(registered).toBe(true);
    const aborted = abortConversationRequest(key);

    expect(aborted).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(abortConversationRequest(key)).toBe(false);
  });

  it("returns false when aborting an unknown request", () => {
    const key = buildConversationAbortKey({
      userId: 9,
      projectId: 9,
      stepNumber: 9,
      requestId: "missing_request",
    });

    releaseConversationAbortController(key);
    expect(abortConversationRequest(key)).toBe(false);
  });

  it("rejects duplicate key registration", () => {
    const key = buildConversationAbortKey({
      userId: 2,
      projectId: 11,
      stepNumber: 1,
      requestId: "dup_case_1",
    });
    const first = new AbortController();
    const second = new AbortController();

    expect(registerConversationAbortController(key, first)).toBe(true);
    expect(registerConversationAbortController(key, second)).toBe(false);
    expect(abortConversationRequest(key)).toBe(true);
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(false);
  });
});
