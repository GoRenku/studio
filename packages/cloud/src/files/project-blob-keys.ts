/** Where the blobs of one Project live in the bucket; each blob key adds a random id. */
export function projectBlobPrefix(input: { accountId: string; projectId: string }): string {
  return `accounts/${input.accountId}/projects/${input.projectId}/blobs/`;
}
