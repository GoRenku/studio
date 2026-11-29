/** Starts the browser's download of a Studio API file that the server sends as an attachment. */
export function downloadStudioFile(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.click();
}
