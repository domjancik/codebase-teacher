import type { RequestHandler } from "express";
import { principal } from "./store";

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
    res.locals.principal = principal;
    next();
  };
}
