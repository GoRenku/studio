/** The `projectName` a JSON request body gives as a string, or null when it gives none. */
export function projectNameInBody(body: string): string | null {
  try {
    const value = JSON.parse(body) as { projectName?: unknown } | null;
    return typeof value?.projectName === 'string' ? value.projectName : null;
  } catch {
    return null;
  }
}
