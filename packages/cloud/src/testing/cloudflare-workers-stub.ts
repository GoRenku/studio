// Node test stand-in for the `cloudflare:workers` module; only class shapes are needed.
export class DurableObject<E = unknown> {
  constructor(protected ctx: unknown, protected env: E) {}
}
