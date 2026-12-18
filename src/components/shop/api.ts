/** Small JSON client for the site's own API. Errors carry the server's message and details. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
    readonly details: Record<string, unknown> | undefined,
    readonly retryAfterSeconds: number | undefined,
  ) {
    super(message);
  }
}

export async function api<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
) {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "We couldn't reach Gulshan Home. Check your connection and try again.",
      0,
      undefined,
      undefined,
      undefined,
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error ?? {};
    const retry = Number(e.retryAfterSeconds ?? res.headers.get("retry-after")) || undefined;
    throw new ApiError(
      e.message ?? "Something went wrong. Please try again.",
      res.status,
      e.code,
      e.details,
      retry,
    );
  }
  return data as T;
}
