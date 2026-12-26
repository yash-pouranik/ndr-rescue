import type { Queryable } from "./tms/write-ledger.ts";
import type { ConvState } from "./agent/conversation.ts";
import { SEED_BRANDS, normalizeBrandConfig, type BrandConfig } from "./brands.ts";
import type { VoiceCallRecord } from "./voice.ts";

/**
 * Persists conversations, hashed STOP opt-outs, brand configs, and outbound voice calls
 * in the same PGlite/PostgreSQL database as the TMS write ledger so restarts lose nothing.
 */
export class AppStorage {
  constructor(private readonly db: Queryable) {}

  async migrate(): Promise<void> {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS conversations (
        id          text PRIMARY KEY,
        awb         text NOT NULL UNIQUE,
        state       jsonb NOT NULL,
        updated_at  timestamptz NOT NULL DEFAULT now()
      )`);
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS opt_outs (
        phone_hash  text PRIMARY KEY,
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS brand_configs (
        brand       text PRIMARY KEY,
        config      jsonb NOT NULL,
        updated_at  timestamptz NOT NULL DEFAULT now()
      )`);
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS voice_calls (
        id          text PRIMARY KEY,
        conv_id     text NOT NULL,
        awb         text NOT NULL,
        record      jsonb NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);
    for (const b of SEED_BRANDS) {
      await this.db.query(
        `INSERT INTO brand_configs (brand, config) VALUES ($1, $2::jsonb) ON CONFLICT (brand) DO NOTHING`,
        [b.brand, JSON.stringify(b)],
      );
    }
  }

  async saveConversation(state: ConvState): Promise<void> {
    await this.db.query(
      `INSERT INTO conversations (id, awb, state, updated_at)
       VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
      [state.id, state.awb, JSON.stringify(state)],
    );
  }

  async loadConversations(): Promise<ConvState[]> {
    const { rows } = await this.db.query(`SELECT state FROM conversations ORDER BY updated_at ASC`);
    return rows.map((r) => r.state as ConvState);
  }

  async addOptOut(phoneHash: string): Promise<void> {
    await this.db.query(
      `INSERT INTO opt_outs (phone_hash) VALUES ($1) ON CONFLICT (phone_hash) DO NOTHING`,
      [phoneHash],
    );
  }

  async loadOptOuts(): Promise<string[]> {
    const { rows } = await this.db.query(`SELECT phone_hash FROM opt_outs`);
    return rows.map((r) => r.phone_hash as string);
  }

  async saveBrand(cfg: BrandConfig): Promise<BrandConfig> {
    const clean = normalizeBrandConfig(cfg.brand, cfg);
    await this.db.query(
      `INSERT INTO brand_configs (brand, config, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (brand) DO UPDATE SET config = EXCLUDED.config, updated_at = now()`,
      [clean.brand, JSON.stringify(clean)],
    );
    return clean;
  }

  async loadBrands(): Promise<BrandConfig[]> {
    const { rows } = await this.db.query(`SELECT brand, config FROM brand_configs ORDER BY brand ASC`);
    return rows.map((r) => normalizeBrandConfig(r.brand, r.config));
  }

  async saveVoiceCall(rec: VoiceCallRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO voice_calls (id, conv_id, awb, record)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET record = EXCLUDED.record`,
      [rec.id, rec.convId, rec.awb, JSON.stringify(rec)],
    );
  }

  async loadVoiceCalls(): Promise<VoiceCallRecord[]> {
    const { rows } = await this.db.query(`SELECT record FROM voice_calls ORDER BY created_at DESC`);
    return rows.map((r) => r.record as VoiceCallRecord);
  }
}
