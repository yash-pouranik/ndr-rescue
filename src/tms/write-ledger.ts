import type { TmsWrite } from "./types.ts";

export type WriteStatus = "pending" | "applied" | "rejected";

export interface WriteRecord {
  tenant: string;
  /** Sent as the Idempotency-Key. The TMS shares keys across shipments, so it must be globally unique. */
  key: string;
  awb: string;
  /** One confirmed customer decision. The same intent never writes twice. */
  intentId: string;
  write: TmsWrite;
  /** The customer asked to move an existing booking. Stored so a resumed write keeps it. */
  replace: boolean;
  status: WriteStatus;
  errorCode: string | null;
}

export interface WriteLedger {
  /**
   * Save the record, or return the one already stored for this tenant, awb, intent and action.
   * A new record supersedes older pending ones for the same awb and action, so resuming an old
   * write can never undo a newer decision.
   */
  begin(record: WriteRecord): Promise<WriteRecord>;
  finish(key: string, status: "applied" | "rejected", errorCode?: string): Promise<void>;
  pending(tenant: string): Promise<WriteRecord[]>;
}

export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

/** Works with a `pg` Pool in production and PGlite in tests. */
export class PgWriteLedger implements WriteLedger {
  private readonly db: Queryable;
  constructor(db: Queryable) {
    this.db = db;
  }

  async migrate(): Promise<void> {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS tms_writes (
        key         text PRIMARY KEY,
        tenant      text NOT NULL,
        awb         text NOT NULL,
        intent_id   text NOT NULL,
        action      text NOT NULL,
        body        jsonb NOT NULL,
        replace     boolean NOT NULL DEFAULT false,
        status      text NOT NULL DEFAULT 'pending',
        error_code  text,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant, awb, intent_id, action)
      )`);
  }

  async begin(r: WriteRecord): Promise<WriteRecord> {
    const inserted = await this.db.query(
      `INSERT INTO tms_writes (key, tenant, awb, intent_id, action, body, replace)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
       ON CONFLICT (tenant, awb, intent_id, action) DO NOTHING RETURNING key`,
      [r.key, r.tenant, r.awb, r.intentId, r.write.action, JSON.stringify(r.write.body), r.replace],
    );
    if (inserted.rows.length) {
      await this.db.query(
        `UPDATE tms_writes SET status='rejected', error_code='SUPERSEDED', updated_at=now()
         WHERE tenant=$1 AND awb=$2 AND action=$3 AND status='pending' AND key<>$4`,
        [r.tenant, r.awb, r.write.action, r.key],
      );
    }
    const { rows } = await this.db.query(
      `SELECT * FROM tms_writes WHERE tenant=$1 AND awb=$2 AND intent_id=$3 AND action=$4`,
      [r.tenant, r.awb, r.intentId, r.write.action],
    );
    return toRecord(rows[0]);
  }

  async finish(key: string, status: "applied" | "rejected", errorCode?: string): Promise<void> {
    await this.db.query(
      `UPDATE tms_writes SET status=$2, error_code=$3, updated_at=now() WHERE key=$1`,
      [key, status, errorCode ?? null],
    );
  }

  async pending(tenant: string): Promise<WriteRecord[]> {
    const { rows } = await this.db.query(
      `SELECT * FROM tms_writes WHERE tenant=$1 AND status='pending' ORDER BY created_at, key`,
      [tenant],
    );
    return rows.map(toRecord);
  }
}

function toRecord(row: any): WriteRecord {
  return {
    tenant: row.tenant,
    key: row.key,
    awb: row.awb,
    intentId: row.intent_id,
    write: { action: row.action, body: row.body } as TmsWrite,
    replace: row.replace,
    status: row.status,
    errorCode: row.error_code,
  };
}
