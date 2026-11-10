// In-memory stand-in for a Durable Object's synchronous key-value storage, for Node tests.
export function memoryDurableStorage(): DurableObjectStorage {
  const values = new Map<string, unknown>();
  return {
    kv: {
      get: (key: string) => values.get(key),
      put: (key: string, value: unknown) => void values.set(key, value),
      delete: (key: string) => values.delete(key),
      list: () => values.entries(),
    },
  } as unknown as DurableObjectStorage;
}
