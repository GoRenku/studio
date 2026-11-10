/** Lists every object under a prefix, following R2's pages. */
export async function listAllObjects(bucket: R2Bucket, options: Omit<R2ListOptions, 'cursor'>): Promise<{ objects: R2Object[]; delimitedPrefixes: string[] }> {
  const objects: R2Object[] = [];
  const delimitedPrefixes: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ ...options, cursor });
    objects.push(...page.objects);
    delimitedPrefixes.push(...page.delimitedPrefixes);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { objects, delimitedPrefixes };
}
