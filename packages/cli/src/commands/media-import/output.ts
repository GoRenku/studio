import type { AssetFile, MediaImportListReport, SceneStoryboardImagesImportReport } from '@gorenku/studio-core/client';
import type { GenerationMediaAttachmentReport } from '@gorenku/studio-core/server';

type MediaImportReport = GenerationMediaAttachmentReport | SceneStoryboardImagesImportReport | MediaImportListReport;

export function renderMediaImport(report: MediaImportReport): string {
  return `Media import completed\n${JSON.stringify(completionWithoutProvenance(report), null, 2)}`;
}

function completionWithoutProvenance(report: MediaImportReport) {
  if ('assetFile' in report) {
    return singleAttachment(report);
  }
  if ('imports' in report) {
    return { ...report, imports: report.imports.map((item) => ({ ...item, assetFile: assetFileWithoutProvenance(item.assetFile) })) };
  }
  return { ...report, imported: report.imported.map(assetFileWithoutProvenance) };
}

function singleAttachment(report: GenerationMediaAttachmentReport) {
  const { generationProvenance: _provenance, ...completion } = report;
  return { ...completion, assetFile: assetFileWithoutProvenance(report.assetFile) };
}

function assetFileWithoutProvenance(assetFile: AssetFile) {
  const { generationProvenance: _provenance, ...metadata } = assetFile;
  return metadata;
}
