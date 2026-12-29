import type { RequestHandler } from "express";


export function standalone(port: number): RequestHandler {
  return (req, res, next) => {
    const host = req.get("host") ?? "",
      origin = req.get("origin");
    const allowed = ["127.0.0.1:" + port, "localhost:" + port];
    if (
      !allowed.includes(host) ||
      (origin && origin !== "http://" + host) ||
      req.get("sec-fetch-site") === "cross-site"
    ) {
      res.sendStatus(403);
      return;
    }
    next();
  };
}

// TLS terminates at a trusted gateway. Never derive the expected origin from
// forwarded headers. Browser writes must carry the configured Origin.
export function hostedOrigin(origin: string): RequestHandler {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin)
    throw Error("Expected a canonical HTTPS origin.");
  return (req, res, next) => {
    const supplied = req.get("origin");
    const read = req.method === "GET" || req.method === "HEAD";
    const site = req.get("sec-fetch-site");
    if (
      req.get("host") !== url.host ||
      ((!read || supplied !== undefined) && supplied !== origin) ||
      (site && site !== "same-origin" && site !== "none" && (!read || req.get("sec-fetch-mode") !== "navigate"))
    ) {
      res.sendStatus(403);
      return;
    }
    next();
  };
}
