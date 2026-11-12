import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';

const runProgram = promisify(execFile);

/** Large enough for the listing of an archive with hundreds of thousands of members. */
const LISTING_LIMIT_BYTES = 64 * 1024 ** 2;
const GZIP_ARCHIVE = /\.(tar\.gz|tgz)$/i;

/** One member of a tar archive: its name exactly as stored, and what kind of entry it is. */
export interface TarArchiveMember {
  path: string;
  kind: 'file' | 'folder' | 'other';
}

/** The first character of a verbose listing line is the entry type. */
const MEMBER_KINDS: Readonly<Record<string, TarArchiveMember['kind']>> = { '-': 'file', d: 'folder' };

/**
 * Lists a `.tar`, `.tar.gz` or `.tgz` archive with the system tar program:
 * names from a plain listing, kinds from a verbose one. Absolute names are
 * listed as stored (-P) so they can be refused.
 */
export async function listTarArchive(archivePath: string): Promise<TarArchiveMember[]> {
  const read = ['-P', ...compressionFlags(archivePath), '-f', archivePath];
  const names = listingLines(await runTar(['-t', ...read], `read ${path.basename(archivePath)}`));
  const verbose = listingLines(await runTar(['-t', '-v', ...read], `read ${path.basename(archivePath)}`));
  if (names.length !== verbose.length) {
    throw unsafeArchive(archivePath, [{ path: path.basename(archivePath), reason: 'has a listing tar cannot read line by line' }]);
  }
  return names.map((name, index) => ({ path: name, kind: MEMBER_KINDS[verbose[index]!.charAt(0)] ?? 'other' }));
}

/**
 * Unpacks an archive into `destination`, after listing it first: when any
 * member is not a regular file or folder at a relative path, the whole archive
 * is refused, naming each such member, and nothing is written.
 */
export async function unpackTarArchive(archivePath: string, destination: string): Promise<TarArchiveMember[]> {
  const members = await listTarArchive(archivePath);
  const unsafe = members.flatMap((member) => {
    const reason = unsafeMemberReason(member);
    return reason ? [{ path: member.path, reason }] : [];
  });
  if (unsafe.length > 0) {
    throw unsafeArchive(archivePath, unsafe);
  }
  await fs.mkdir(destination, { recursive: true });
  await runTar(['-x', ...compressionFlags(archivePath), '-f', archivePath, '-C', destination], `unpack ${path.basename(archivePath)}`);
  return members;
}

/** Files and folders to pack, as paths relative to `root` such as `.`; members keep those paths. */
export interface TarArchiveSource {
  root: string;
  members: readonly string[];
}

/**
 * Packs the sources, in order, into a new uncompressed `.tar` at
 * `archivePath`: the first creates it and the rest are appended. Member
 * names go to tar in a list file, so a source may name any number of files.
 */
export async function packTarArchive(archivePath: string, sources: readonly TarArchiveSource[]): Promise<void> {
  const memberList = `${archivePath}.members`;
  try {
    for (const [index, source] of sources.entries()) {
      // A leading ./ keeps a name that starts with a dash from reading as an option.
      await fs.writeFile(memberList, source.members.map((member) => `${member === '.' || member.startsWith('./') ? member : `./${member}`}\n`).join(''));
      await runTar([index === 0 ? '-c' : '-r', '-f', archivePath, '-C', source.root, '-T', memberList], `pack ${path.basename(archivePath)}`);
    }
  } finally {
    await fs.rm(memberList, { force: true });
  }
}

function unsafeMemberReason(member: TarArchiveMember): string | null {
  if (member.kind === 'other') {
    return 'is not a regular file or folder';
  }
  if (member.path.startsWith('/')) {
    return 'has an absolute path';
  }
  return member.path.split('/').includes('..') ? 'has a .. segment that reaches outside the archive' : null;
}

function unsafeArchive(archivePath: string, members: { path: string; reason: string }[]): StructuredError {
  const archive = path.basename(archivePath);
  return new StructuredError({
    code: 'SANDBOX_UPLOAD_ARCHIVE_UNSAFE',
    message: `${archive} was not unpacked, and nothing from it was written: ${members.map((member) => `${member.path} ${member.reason}`).join('; ')}.`,
    issues: members.map((member) => createDiagnosticError('SANDBOX_UPLOAD_ARCHIVE_UNSAFE', `${member.path} ${member.reason}.`, { path: [archive, member.path] })),
    suggestion: 'Make the archive again from a folder of regular files, for example with tar -cf sources.tar -C sources .',
  });
}

function compressionFlags(archivePath: string): string[] {
  return GZIP_ARCHIVE.test(archivePath) ? ['-z'] : [];
}

function listingLines(stdout: string): string[] {
  return stdout.split('\n').filter((line) => line.length > 0);
}

/** Runs the tar program with an argument list and no shell. */
async function runTar(args: string[], action: string): Promise<string> {
  try {
    return (await runProgram('tar', args, { encoding: 'utf8', maxBuffer: LISTING_LIMIT_BYTES })).stdout;
  } catch (error) {
    throw new StructuredError({ code: 'SANDBOX_ARCHIVE_TAR_FAILED', message: `tar could not ${action}: ${tarFailureDetail(error)}` });
  }
}

function tarFailureDetail(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  if (typeof stderr === 'string' && stderr.trim()) {
    return stderr.trim().slice(0, 500);
  }
  return error instanceof Error ? error.message : String(error);
}
