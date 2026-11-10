import { MediaGenerationPreviewDialogHost } from '@/features/media-generation-request/media-generation-preview-dialog-host';
import { MediaGenerationRequestInspectorProvider } from '@/features/media-generation-request/media-generation-request-inspector-provider';
import { StudioSetupGate } from '@/app/studio-setup-gate';
import { Toaster } from '@/ui/sonner';
import { CloudStatusBanner } from './cloud-status-banner';
import { useCloudStatus } from './use-cloud-status';
import { useStudioUpdate } from './use-studio-update';

export default function App() {
  const update = useStudioUpdate();
  const cloudStatus = useCloudStatus();
  return (
    <MediaGenerationRequestInspectorProvider>
      <CloudStatusBanner status={cloudStatus} />
      <StudioSetupGate update={update} />
      <MediaGenerationPreviewDialogHost />
      <Toaster richColors position='bottom-right' />
    </MediaGenerationRequestInspectorProvider>
  );
}
