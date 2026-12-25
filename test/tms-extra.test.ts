import { expect, it } from "vitest";
import { TmsClient } from "../src/tms/client.ts";
import { PGlite } from "@electric-sql/pglite";
import { PgWriteLedger } from "../src/tms/write-ledger.ts";
import { FakeTms } from "./fake-tms.ts";

it("works with the default limiter and fetch when none are passed", async () => {
  const tms = await new FakeTms().start();
  tms.addShipment("DLVDEF");
  const db = new PGlite();
  const ledger = new PgWriteLedger(db);
  await ledger.migrate();
  const client = new TmsClient({ baseUrl: tms.url, apiKey: "default-defaults", ledger });
  expect((await client.getShipment("DLVDEF")).awb).toBe("DLVDEF");
  await db.close();
  await tms.stop();
});
