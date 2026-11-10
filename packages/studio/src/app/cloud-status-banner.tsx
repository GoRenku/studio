import { CloudOff, TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription } from '@/ui/alert';
import { Button } from '@/ui/button';
import type { CloudStatus } from '@/services/cloud-status-api';

/** Cloud edition only: tells the person when their sandbox is asleep or their work is not being saved. */
export function CloudStatusBanner({ status }: { status: CloudStatus | null }) {
  if (status?.phase === 'asleep') {
    return (
      <div className='fixed inset-x-0 top-3 z-50 flex justify-center px-4'>
        <Alert className='w-auto max-w-xl shadow-lg'>
          <CloudOff />
          <AlertDescription className='flex items-center gap-3'>
            <span>Studio is asleep. Your work is saved.</span>
            <Button type='button' size='sm' onClick={() => window.location.reload()}>
              Wake Studio
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  if (status?.saveFailing) {
    const since = status.lastSavedAt ? new Date(status.lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
    return (
      <div className='fixed inset-x-0 top-3 z-50 flex justify-center px-4'>
        <Alert variant='destructive' className='w-auto max-w-xl shadow-lg'>
          <TriangleAlert />
          <AlertDescription>
            {since ? `Not saved since ${since}.` : 'Not saved yet.'} {status.saveFailing.message}
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  return null;
}
