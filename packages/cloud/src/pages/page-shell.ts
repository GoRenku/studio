/** The front door's own small pages (sign-in problems, history, downloads) share this frame. */
export function renderPage(options: { title: string; body: string; status?: number; headers?: HeadersInit }): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)} · Renku Cloud</title>
<style>
:root { color-scheme: dark; --bg: #121212; --panel: #1c1c1c; --text: #ececec; --muted: #a3a3a3; --accent: #e8b931; --line: #2e2e2e; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 760px; margin: 12vh auto 0; padding: 0 24px; }
h1 { font-size: 22px; margin: 0 0 12px; }
p { color: var(--muted); margin: 0 0 12px; }
a { color: var(--accent); }
table { width: 100%; border-collapse: collapse; margin-top: 16px; }
td, th { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }
th { color: var(--muted); font-weight: 500; }
form { display: inline; }
.folder-choice { display: block; margin: 0 0 12px; }
.folders { list-style: none; margin: 0 0 12px; padding: 0; }
.folders .folders { margin: 4px 0 0; padding-left: 22px; }
.folders li { margin: 4px 0; }
summary { cursor: pointer; }
.action { background: var(--accent); color: #141414; border: 0; border-radius: 6px; padding: 6px 12px; font: inherit; cursor: pointer; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 12px; }
select, input { max-width: 100%; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 5px 8px; font: inherit; }
.notice { color: var(--text); }
</style>
</head>
<body><main>${options.body}</main></body>
</html>`;
  return new Response(html, { status: options.status ?? 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...Object.fromEntries(new Headers(options.headers)) } });
}

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
