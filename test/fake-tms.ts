import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Stand-in for the TMS, matching what the sandbox was seen to do on 2026-12-25:
 * idempotency keys are shared across shipments, a repeated key returns 200 and changes nothing,
 * and a second re-attempt is accepted. Faults are used up one per request.
 */
export type Fault =
  | "500-before" // fails, nothing written
  | "500-after" // written, then the caller gets a 500
  | "drop-after" // written, then the connection dies
  | "hang-after" // written, then no response
  | "429";

export class FakeTms {
  faults: Fault[] = [];
  requests: { method: string; path: string; key?: string }[] = [];
  shipments = new Map<string, any>();
  ndrs: any[] = [];
  private keys = new Set<string>();
  private server!: Server;
  url = "";

  async start(): Promise<this> {
    this.server = createServer(async (req, res) => {
      let raw = "";
      for await (const c of req) raw += c;
      const url = new URL(req.url!, "http://x");
      const key = req.headers["idempotency-key"] as string | undefined;
      this.requests.push({ method: req.method!, path: url.pathname, key });
      const send = (code: number, body: unknown, headers = {}) =>
        res.writeHead(code, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
      const err = (code: number, c: string) => send(code, { error: { code: c, message: c } });

      const fault = this.faults.shift();
      if (fault === "429") return send(429, { error: { code: "RATE_LIMITED" } }, { "retry-after": "2" });
      if (fault === "500-before") return err(500, "INTERNAL");
      const [code, body] = this.handle(req.method!, url, raw ? JSON.parse(raw) : {}, key);
      if (fault === "500-after") return err(500, "INTERNAL");
      if (fault === "drop-after") return req.socket.destroy();
      if (fault === "hang-after") return;
      send(code, body);
    });
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((r) => this.server.close(() => r()));
  }

  addShipment(awb: string): any {
    const s = {
      awb,
      status: "NDR",
      payment_mode: "COD",
      address: { line1: "1, Old Road", city: "Mumbai", pincode: "400013" },
      next_attempt: null,
      opted_out: false,
      timeline: [{ at: new Date().toISOString(), event: "DELIVERY_FAILED", detail: "" }],
    };
    this.shipments.set(awb, s);
    return s;
  }

  events(awb: string): string[] {
    return this.shipments.get(awb).timeline.map((t: any) => t.event);
  }

  private handle(method: string, url: URL, body: any, key?: string): [number, unknown] {
    const [, , resource, id, action] = url.pathname.split("/");
    if (resource === "ndr") {
      const awb = url.searchParams.get("awb");
      const all = awb ? this.ndrs.filter((n) => n.awb === awb) : this.ndrs;
      const page = Number(url.searchParams.get("page") ?? 1);
      const per = Number(url.searchParams.get("per_page") ?? 50);
      const more = page * per < all.length;
      return [200, { data: all.slice((page - 1) * per, page * per), next_page: more ? page + 1 : null }];
    }
    if (resource === "pincodes") return [200, { pincode: id, valid: true, serviceable: id !== "999999" }];
    const s = this.shipments.get(id!);
    if (!s) return [404, { error: { code: "NOT_FOUND" } }];
    if (method === "GET") return [200, s];
    if (key && this.keys.has(key)) return [200, s];
    if (s.opted_out && action !== "opt-out") return [409, { error: { code: "OPTED_OUT" } }];
    const add = (event: string) => s.timeline.push({ at: new Date().toISOString(), event, detail: "" });
    if (action === "address") {
      if (body.pincode === "999999") return [422, { error: { code: "NOT_SERVICEABLE" } }];
      s.address = body;
      add("ADDRESS_UPDATED");
    } else if (action === "reattempt") {
      s.status = "REATTEMPT_SCHEDULED";
      s.next_attempt = { date: body.date, slot: body.slot };
      add("REATTEMPT_SCHEDULED");
    } else if (action === "payment-mode") {
      s.payment_mode = "PREPAID_PENDING";
      add("PAYMENT_LINK_SENT");
    } else if (action === "rto") {
      s.status = "RTO_CONFIRMED";
      s.next_attempt = null;
      add("RTO_CONFIRMED");
    } else if (action === "opt-out") {
      s.opted_out = true;
      add("CUSTOMER_OPTED_OUT");
    }
    if (key) this.keys.add(key);
    return [200, s];
  }
}
