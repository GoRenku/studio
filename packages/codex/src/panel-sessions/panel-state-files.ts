import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import type { PanelRecordLifetime, PanelRecords, PanelStateStorage } from './panel-state-storage.js';

const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * One kind of panel record kept as files, so a panel keeps working after the
 * agent reconnects or the server restarts. Reads and writes are synchronous so
 * the stores keep their synchronous API; every read or write counts as use.
 */
export class PanelStateFiles<TRecord> implements PanelRecords<TRecord> {
  private readonly folder: string;

  constructor(stateFolder: string, kind: string, private readonly lifetime: PanelRecordLifetime) {
    this.folder = path.join(stateFolder, kind);
    this.removeExpired();
  }

  read(id: string): TRecord | undefined {
    const file = this.file(id);
    if (!file) return undefined;
    let modifiedMs: number;
    try {
      modifiedMs = fs.statSync(file).mtimeMs;
    } catch {
      return undefined;
    }
    if (Date.now() - modifiedMs > this.lifetime.afterLastUseMs) {
      fs.rmSync(file, { force: true });
      return undefined;
    }
    const now = new Date();
    fs.utimesSync(file, now, now);
    return v8.deserialize(fs.readFileSync(file)) as TRecord;
  }

  write(id: string, record: TRecord): void {
    const file = this.file(id);
    if (!file) throw new TypeError(`Invalid panel record id: ${id}`);
    fs.mkdirSync(this.folder, { recursive: true });
    const staging = `${file}.${process.pid}.writing`;
    fs.writeFileSync(staging, v8.serialize(record));
    fs.renameSync(staging, file);
  }

  private file(id: string): string | undefined {
    return RECORD_ID.test(id) ? path.join(this.folder, `${id}.v8`) : undefined;
  }

  private removeExpired(): void {
    let names: string[];
    try {
      names = fs.readdirSync(this.folder);
    } catch {
      return;
    }
    const cutoff = Date.now() - this.lifetime.afterLastUseMs;
    for (const name of names) {
      const file = path.join(this.folder, name);
      try {
        if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
      } catch {
        // Another server may have removed it first.
      }
    }
  }
}

/** Panel records in a folder on this computer, one file per record. */
export class PanelStateFolder implements PanelStateStorage {
  constructor(private readonly folder: string) {}

  records<TRecord>(kind: string, lifetime: PanelRecordLifetime): PanelRecords<TRecord> {
    return new PanelStateFiles<TRecord>(this.folder, kind, lifetime);
  }
}
