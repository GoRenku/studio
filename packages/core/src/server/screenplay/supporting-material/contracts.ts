import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { AssetFile } from '../../../client/index.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import type { ProjectFileSource } from '../../project-files/project-file-source.js';

/** Supporting material to import: the Project, and the file, from outside the Project or a Project file such as an upload. */
export type ImportScreenplaySupportingMaterialInput = RenkuConfigPathOptions & ProjectFileSource & {
  projectName: string;
};

export interface ImportScreenplaySupportingMaterialReport {
  valid: true;
  warnings: DiagnosticIssue[];
  status: 'imported' | 'unchanged';
  project: {
    id: string;
    projectName: string;
    projectFolder: string;
  };
  material: AssetFile;
  resourceKeys: string[];
}
