// Messages here reach logs, so they never include request bodies (addresses, names, phones).

export class TmsError extends Error {
  override name = "TmsError";
}

/** The TMS understood the request and refused it. Retrying will not help. */
export class TmsRejectedError extends TmsError {
  override name = "TmsRejectedError";
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`TMS rejected the request: ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

/** Retries ran out. For a write, the TMS may or may not have applied it. */
export class TmsUnavailableError extends TmsError {
  override name = "TmsUnavailableError";
}

/** The TMS said OK but the shipment does not show the change. */
export class TmsNotAppliedError extends TmsError {
  override name = "TmsNotAppliedError";
}

/** We refused to send the write: it would double-book or undo a final state. */
export class TmsConflictError extends TmsError {
  override name = "TmsConflictError";
  readonly code: "ALREADY_SCHEDULED" | "ALREADY_RTO" | "INTENT_REUSED";
  constructor(code: TmsConflictError["code"], message: string) {
    super(message);
    this.code = code;
  }
}
