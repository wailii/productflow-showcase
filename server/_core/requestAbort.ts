const requestAbortControllers = new Map<string, AbortController>();

export function buildConversationAbortKey(params: {
  userId: number;
  projectId: number;
  stepNumber: number;
  requestId: string;
}) {
  return `${params.userId}:${params.projectId}:${params.stepNumber}:${params.requestId}`;
}

export function registerConversationAbortController(
  key: string,
  controller: AbortController
) {
  if (requestAbortControllers.has(key)) {
    return false;
  }
  requestAbortControllers.set(key, controller);
  return true;
}

export function releaseConversationAbortController(
  key: string,
  controller?: AbortController
) {
  if (!controller) {
    return requestAbortControllers.delete(key);
  }
  if (requestAbortControllers.get(key) !== controller) {
    return false;
  }
  return requestAbortControllers.delete(key);
}

export function abortConversationRequest(key: string) {
  const controller = requestAbortControllers.get(key);
  if (!controller) return false;
  controller.abort();
  requestAbortControllers.delete(key);
  return true;
}
