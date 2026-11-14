/**
 * The request as sent into the container. The public address is HTTPS, but
 * Cloudflare connects to a container's ports only over plain HTTP; that hop
 * stays on Cloudflare's own network. Path, query, method, headers and body
 * are unchanged.
 */
export function containerRequest(request: Request): Request {
  const url = new URL(request.url);
  if (url.protocol === 'http:') {
    return request;
  }
  url.protocol = 'http:';
  return new Request(url, request);
}
