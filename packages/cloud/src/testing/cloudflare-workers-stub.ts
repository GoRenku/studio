// Node test stand-in for the `cloudflare:workers` module; only class shapes are needed.
export class WorkerEntrypoint<E = unknown, P = unknown> {
  protected ctx = { props: {} as P };
  protected env = {} as E;
}
export class DurableObject<E = unknown> {
  constructor(protected ctx: unknown, protected env: E) {}
}
