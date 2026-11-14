import { installProcessCoreHost } from '../core-host/core-host.js';
import { createLocalCoreHost } from '../core-host/local-core-host.js';

installProcessCoreHost(createLocalCoreHost());
