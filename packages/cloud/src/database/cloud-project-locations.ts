/** How the cloud names an account's Project Library and its Projects in answers and messages. */
export function cloudStorageRoot(accountId: string): string {
  return `renku-cloud://${accountId}`;
}

export function cloudProjectFolder(accountId: string, projectName: string): string {
  return `${cloudStorageRoot(accountId)}/${projectName}`;
}
