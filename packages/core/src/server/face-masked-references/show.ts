import type {
  FaceMaskedReference,
  ShowFaceMaskedReferenceInput,
} from '../../client/face-masked-references.js';
import { withProject } from '../project-operation.js';
import { readFaceMaskTarget } from './target.js';

export async function showFaceMaskedReference(
  input: ShowFaceMaskedReferenceInput
): Promise<FaceMaskedReference> {
  return withProject(input, ({ session, files }) => readFaceMaskTarget({
    session,
    files,
    assetFileId: input.assetFileId,
  }));
}
