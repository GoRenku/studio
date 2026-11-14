/**
 * How the cloud names an account's Project Library and its Projects in
 * answers and messages; no file lives there. Core keeps a Project Library's
 * root as an absolute path in the account's Renku config, and Studio's focus
 * compares that root with the library's, so the name is an absolute path.
 */
export function cloudStorageRoot(accountId: string): string {
  return `/renku-cloud/${accountId}`;
}

export function cloudProjectFolder(accountId: string, projectName: string): string {
  return `${cloudStorageRoot(accountId)}/${projectName}`;
}
