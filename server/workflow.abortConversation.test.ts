import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as dbHelpers from "./db-helpers";
import {
  buildConversationAbortKey,
  registerConversationAbortController,
} from "./_core/requestAbort";

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(userId: number = 1): TrpcContext {
  const user: AuthenticatedUser = {
    id: userId,
    openId: `test-user-${userId}`,
    email: `test${userId}@example.com`,
    name: `Test User ${userId}`,
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

describe("workflow.abortConversation", () => {
  it("returns aborted=false when request key is not active", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const project = await caller.projects.create({
      title: "Abort Flow Test",
      rawRequirement: "test",
    });

    const result = await caller.workflow.abortConversation({
      projectId: project.id,
      stepNumber: 0,
      requestId: "request_key_001",
    });

    expect(result).toEqual({
      success: true,
      aborted: false,
    });

    await dbHelpers.deleteProject(project.id, ctx.user.id);
  });

  it("aborts an active request key", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const project = await caller.projects.create({
      title: "Abort Active Request Test",
      rawRequirement: "test",
    });

    const requestId = "request_key_002";
    const abortKey = buildConversationAbortKey({
      userId: ctx.user.id,
      projectId: project.id,
      stepNumber: 1,
      requestId,
    });
    const controller = new AbortController();
    registerConversationAbortController(abortKey, controller);

    const result = await caller.workflow.abortConversation({
      projectId: project.id,
      stepNumber: 1,
      requestId,
    });

    expect(result).toEqual({
      success: true,
      aborted: true,
    });
    expect(controller.signal.aborted).toBe(true);

    await dbHelpers.deleteProject(project.id, ctx.user.id);
  });
});
