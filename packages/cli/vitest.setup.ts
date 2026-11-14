import { createLocalCoreHost, installProcessCoreHost } from '@gorenku/studio-core/server';

// Tests run as the local edition: Projects in folders.
installProcessCoreHost(createLocalCoreHost());
