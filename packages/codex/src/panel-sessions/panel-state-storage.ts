/**
 * Panel and review records of one kind, by id. A record lasts a day after its
 * last use. Records are structured-clone data, so Maps and Sets are kept.
 */
export interface PanelRecords<TRecord> {
  read(id: string): TRecord | undefined;
  write(id: string, record: TRecord): void;
}

/** Where panel and review records live: files on this computer, or a Durable Object's storage in the cloud. */
export interface PanelStateStorage {
  records<TRecord>(kind: string): PanelRecords<TRecord>;
}
