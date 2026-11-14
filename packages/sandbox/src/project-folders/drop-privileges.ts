import { StructuredError } from '@gorenku/studio-diagnostics';
import type { SandboxUser } from './folder-layout.js';

/**
 * Switches this process to the sandbox user once the folders are mounted, so
 * Studio, MCP, the Saver and every command they start run without root.
 */
export function dropToSandboxUser(user: SandboxUser): void {
  if (process.getuid?.() !== 0) {
    throw new StructuredError({
      code: 'SANDBOX_PRIVILEGES_UNEXPECTED',
      message: `The sandbox must start as root to mount its project folders, but it runs as user ${process.getuid?.() ?? 'unknown'}.`,
    });
  }
  process.setgroups?.([user.gid]);
  process.setgid?.(user.gid);
  process.setuid?.(user.uid);
  Object.assign(process.env, { HOME: user.home, USER: user.name, LOGNAME: user.name });
}
