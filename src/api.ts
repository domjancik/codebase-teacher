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
    throw Error(e.error || "Request failed.");
  }
  return r.json();
}
