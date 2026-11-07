import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from '@/app/app';
import { ThemeProvider } from '@/app/theme-provider';
import { StagingRecorderPage } from '@/features/staging-recorder/staging-recorder-page';
import { readStagingRecorderRoute } from '@/features/staging-recorder/staging-recorder-route';

const stagingRecorder = readStagingRecorderRoute(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  stagingRecorder ? (
    <StagingRecorderPage projectName={stagingRecorder.projectName} shotPlanId={stagingRecorder.shotPlanId} />
  ) : (
    <StrictMode>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </StrictMode>
  )
);
