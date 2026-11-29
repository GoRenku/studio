import type { ProjectFileDelivery } from '../project-files/project-file-store.js';

/** The file on this computer a local delivery names; tests of the local edition read it. */
export function localFilePath(delivery: ProjectFileDelivery): string {
  if (delivery.kind !== 'localFile') {
    throw new Error(`Expected a file on this computer, not a ${delivery.kind} delivery.`);
  }
  return delivery.absolutePath;
}
