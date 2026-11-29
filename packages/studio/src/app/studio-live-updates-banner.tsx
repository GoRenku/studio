import { WifiOff } from 'lucide-react';
import { Alert, AlertDescription } from '@/ui/alert';

/** Shown while the tab cannot reach its Studio server over its live connection. */
export function StudioLiveUpdatesBanner() {
  return (
    <div className='fixed bottom-4 left-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2'>
      <Alert variant='destructive' className='shadow-lg'>
        <WifiOff />
        <AlertDescription>Studio can&apos;t get live updates on this network. Reload to try again.</AlertDescription>
      </Alert>
    </div>
  );
}
