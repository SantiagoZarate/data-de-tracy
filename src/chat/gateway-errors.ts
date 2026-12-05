export function isGatewayBudgetExceeded(error: unknown) {
  let current = error;
  const visited = new Set<object>();

  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null || visited.has(current)) break;
    visited.add(current);

    const record = current as {
      status?: unknown;
      statusCode?: unknown;
      responseBody?: unknown;
      data?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const status = record.statusCode ?? record.status;
    const details = [record.responseBody, record.data, record.message]
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    if ((status === 402 || status === "402") && details.includes("quota_for_entity_exceeded")) {
      return true;
    }

    current = record.cause;
  }

  return false;
}
