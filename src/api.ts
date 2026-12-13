export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
  get retryable() {
    return this.status >= 500 || this.status === 408 || this.status === 429;
  }
}

export async function request<T = any>(
  url: string,
  body?: unknown,
): Promise<T> {
  const r = await fetch(
    "/api/" + url,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new HttpError(r.status, e.error || "Request failed.");
  }
  return r.json();
}
