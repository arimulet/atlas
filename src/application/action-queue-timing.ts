import { AsyncLocalStorage } from "node:async_hooks";

export interface ActionQueueTiming {
  durations: Record<string, number>;
  counts: Record<string, number>;
  cache: Record<string, string>;
}

const storage = new AsyncLocalStorage<ActionQueueTiming>();

export function withActionQueueTiming<T>(timing: ActionQueueTiming, operation: () => T): T {
  return storage.run(timing, operation);
}

export async function measureActionQueue<T>(name: string, operation: () => Promise<T>): Promise<T> {
  const timing = storage.getStore();
  if (!timing) return operation();
  const start = performance.now();
  try {
    return await operation();
  } finally {
    timing.durations[name] = performance.now() - start;
  }
}

export function measureActionQueueSync<T>(name: string, operation: () => T): T {
  const timing = storage.getStore();
  if (!timing) return operation();
  const start = performance.now();
  try {
    return operation();
  } finally {
    timing.durations[name] = performance.now() - start;
  }
}

export function recordActionQueueCache(name: string, value: string): void {
  const timing = storage.getStore();
  if (timing) timing.cache[name] = value;
}

export function recordActionQueueCount(name: string, value: number): void {
  const timing = storage.getStore();
  if (timing) timing.counts[name] = value;
}
