export type Slot = "morning" | "afternoon" | "evening";
export const SLOTS: readonly Slot[] = ["morning", "afternoon", "evening"];

export type ReasonCode =
  | "CUSTOMER_NOT_REACHABLE"
  | "ADDRESS_ISSUE"
  | "FUTURE_DELIVERY_REQUESTED"
  | "CUSTOMER_REFUSED"
  | "COD_NOT_READY";

export interface Address {
  line1: string;
  landmark?: string;
  city: string;
  pincode: string;
}

export interface NdrEvent {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  customer: { name: string; phone: string; preferred_language: "en" | "hi" | "ta" | null };
  address: Address;
  items: { sku: string; name: string; qty: number }[];
  status?: "open" | "closed";
}

export interface ShipmentState {
  awb: string;
  status: string; // NDR | REATTEMPT_SCHEDULED | RTO_CONFIRMED seen in the sandbox
  payment_mode: string; // COD | PREPAID_PENDING seen in the sandbox
  payment_link?: string | null;
  address: Address;
  next_attempt: { date: string; slot: Slot } | null;
  opted_out: boolean;
}

export interface Shipment extends ShipmentState {
  brand: string;
  cod_amount: number;
  timeline: { at: string; event: string; detail: string }[];
}

export interface PincodeInfo {
  pincode: string;
  valid: boolean;
  serviceable: boolean;
}

/** One change to a shipment. `body` is exactly what the TMS receives. */
export type TmsWrite =
  | { action: "reattempt"; body: { date: string; slot: Slot; note?: string } }
  | { action: "address"; body: { line1: string; landmark: string; city: string; pincode: string } }
  | { action: "payment-mode"; body: { mode: "prepaid" } }
  | { action: "rto"; body: { reason: string } }
  | { action: "opt-out"; body: Record<string, never> };
