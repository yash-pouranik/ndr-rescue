import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Config } from "./config.ts";
import { TmsError } from "./tms/errors.ts";
import { NotFoundError, type Service } from "./service.ts";

const consoleHtml = readFileSync(new URL("./console/index.html", import.meta.url), "utf8");

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function buildServer(svc: Service, cfg: Config) {
  return createServer(async (req, res) => {
    try {
      await route(req, res, svc, cfg);
    } catch (e) {
      if (e instanceof NotFoundError) return send(res, 404, { error: "not_found" });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof TmsError) return send(res, 503, { error: "tms_unavailable" });
      svc.log("request_failed", { path: req.url, kind: (e as Error).name });
      send(res, 500, { error: "internal" });
    }
  });
}

async function route(req: IncomingMessage, res: ServerResponse, svc: Service, cfg: Config) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const p = url.pathname;
  const m = req.method ?? "GET";

  if (m === "GET" && p === "/healthz") return send(res, 200, { ok: true });
  if (m === "GET" && p === "/") {
    res.writeHead(302, { location: "/console/" }).end();
    return;
  }
  if (m === "GET" && (p === "/console" || p === "/console/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(consoleHtml);
    return;
  }

  if (p.startsWith("/api/eval/")) {
    if (!cfg.evalHooks) throw new NotFoundError("eval hooks are off");
    if (m === "POST" && p === "/api/eval/conversations") {
      const b = await readJson(req);
      const awb = str(b.awb);
      const key = str(b.tms_api_key);
      const r = await svc.startFromAwb(awb, key);
      if (!r) return send(res, 409, { error: "opted_out" });
      return send(res, 200, { conversation_id: r.conv.s.id, messages: r.messages.map((text) => ({ text })) });
    }
    const msg = p.match(/^\/api\/eval\/conversations\/([\w-]+)\/messages$/);
    if (m === "POST" && msg) {
      const b = await readJson(req);
      const replies = await svc.handle(msg[1]!, str(b.text));
      return send(res, 200, { messages: replies.map((text) => ({ text })) });
    }
    throw new NotFoundError("no such route");
  }

  if (m === "POST" && p === "/webhooks/ndr") {
    if (!cfg.webhookSecret || !safeEqual(req.headers["x-webhook-secret"], cfg.webhookSecret)) throw new HttpError(401, "unauthorized");
    if (!cfg.defaultTmsKey) throw new HttpError(503, "no TMS key configured");
    const b = await readJson(req);
    const r = await svc.startFromAwb(str(b.awb), cfg.defaultTmsKey);
    return send(res, 202, { started: Boolean(r) });
  }

  if (p.startsWith("/api/console/")) {
    if (!cfg.consoleToken) throw new HttpError(503, "console disabled: set CONSOLE_TOKEN");
    if (!safeEqual(req.headers["x-console-token"] ?? url.searchParams.get("token") ?? undefined, cfg.consoleToken)) {
      throw new HttpError(401, "unauthorized");
    }
    const sub = p.slice("/api/console".length);
    if (m === "GET" && sub === "/metrics") return send(res, 200, svc.metrics());
    if (m === "GET" && sub === "/conversations") {
      const q = Object.fromEntries(url.searchParams);
      return send(res, 200, { items: svc.list(q) });
    }
    const conv = sub.match(/^\/conversations\/([\w-]+)(?:\/(takeover|release|messages))?$/);
    if (conv) {
      const [, id, action] = conv;
      if (!action && m === "GET") return send(res, 200, svc.detail(id!));
      if (action === "takeover" && m === "POST") {
        svc.get(id!).takeover();
        return send(res, 200, svc.detail(id!));
      }
      if (action === "release" && m === "POST") {
        svc.get(id!).release();
        return send(res, 200, svc.detail(id!));
      }
      if (action === "messages" && m === "POST") {
        const text = str((await readJson(req)).text).slice(0, 1000);
        try {
          svc.get(id!).operatorSend(text);
        } catch {
          throw new HttpError(409, "cannot message this customer");
        }
        // Sent to the customer's channel by the chat adapter; recorded here.
        return send(res, 200, svc.detail(id!));
      }
    }
    const tl = sub.match(/^\/shipments\/([\w-]+)\/timeline$/);
    if (m === "GET" && tl) {
      if (!cfg.defaultTmsKey) throw new HttpError(503, "no TMS key configured");
      return send(res, 200, await svc.timeline(tl[1]!, cfg.defaultTmsKey));
    }
    throw new NotFoundError("no such route");
  }

  throw new NotFoundError("no such route");
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  let raw = "";
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new HttpError(413, "body too large");
    raw += chunk;
  }
  try {
    const v = raw ? JSON.parse(raw) : {};
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid JSON object");
  }
}

function str(v: unknown): string {
  if (typeof v !== "string" || v.length === 0) throw new HttpError(400, "missing or invalid field");
  return v;
}

function safeEqual(given: string | string[] | undefined | null, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
