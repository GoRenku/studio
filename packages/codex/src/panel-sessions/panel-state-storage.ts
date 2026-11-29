/** How long a panel or review record lasts after its last use, as the panel code that keeps it decides. */
export interface PanelRecordLifetime {
  afterLastUseMs: number;
}

/** Every panel and review record lasts a day after its last use. */
export const PANEL_RECORD_LIFETIME: PanelRecordLifetime = { afterLastUseMs: 24 * 60 * 60_000 };

/**
 * Panel and review records of one kind, by id. A record lasts its lifetime
 * after its last use; every read or write counts as use. Records are
 * structured-clone data, so Maps and Sets are kept.
 */
export interface PanelRecords<TRecord> {
  read(id: string): TRecord | undefined;
  write(id: string, record: TRecord): void;
}

/** Where panel and review records live: files on this computer, or a Durable Object's storage in the cloud. */
export interface PanelStateStorage {
  records<TRecord>(kind: string, lifetime: PanelRecordLifetime): PanelRecords<TRecord>;
}
