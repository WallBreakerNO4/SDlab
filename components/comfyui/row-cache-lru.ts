export const GLOBAL_ROW_CACHE_MAX_ENTRIES = 240;
export const INSTANCE_ROW_CACHE_MAX_ENTRIES = 160;
export const ROW_PREFETCH_WINDOW = 2;
export const MAX_PREFETCH_QUEUE_BUDGET = 4;

export class BoundedRowCache<K, V> {
  private readonly store = new Map<K, V>();

  constructor(private readonly maxEntries: number) {}

  get(key: K): V | undefined {
    if (!this.store.has(key)) {
      return undefined;
    }
    const value = this.store.get(key) as V;
    this.store.delete(key);
    this.store.set(key, value);
    return value;
  }

  peek(key: K): V | undefined {
    return this.store.get(key);
  }

  has(key: K): boolean {
    return this.store.has(key);
  }

  set(key: K, value: V, protectedKeys?: ReadonlySet<K>): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, value);

    if (this.store.size <= this.maxEntries) {
      return;
    }

    for (const oldestKey of this.store.keys()) {
      if (this.store.size <= this.maxEntries) {
        break;
      }
      if (protectedKeys?.has(oldestKey)) {
        continue;
      }
      this.store.delete(oldestKey);
    }
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  prune(protectedKeys?: ReadonlySet<K>): void {
    if (!protectedKeys) {
      this.store.clear();
      return;
    }
    for (const key of [...this.store.keys()]) {
      if (!protectedKeys.has(key)) {
        this.store.delete(key);
      }
    }
  }

  get size(): number {
    return this.store.size;
  }

  entries(): MapIterator<[K, V]> {
    return this.store.entries();
  }

  values(): MapIterator<V> {
    return this.store.values();
  }

  keys(): MapIterator<K> {
    return this.store.keys();
  }
}

export type RowCacheReader<K, V> = Pick<
  BoundedRowCache<K, V>,
  "get" | "peek" | "has" | "values" | "entries" | "size"
>;

export type ViewportRowRequestPlan = {
  visible: number[];
  prefetch: number[];
  protectedSet: Set<number>;
};

export function planViewportRowRequests(params: {
  visibleYIndexes: readonly number[];
  allYIndexes: readonly number[];
  prefetchWindow?: number;
  maxPrefetch?: number;
}): ViewportRowRequestPlan {
  const {
    visibleYIndexes,
    allYIndexes,
    prefetchWindow = ROW_PREFETCH_WINDOW,
    maxPrefetch = MAX_PREFETCH_QUEUE_BUDGET,
  } = params;

  const visible = [...new Set(visibleYIndexes)];
  const visibleSet = new Set(visible);
  const positionByYIndex = new Map<number, number>();
  for (let position = 0; position < allYIndexes.length; position += 1) {
    const yIndex = allYIndexes[position];
    if (typeof yIndex === "number" && !positionByYIndex.has(yIndex)) {
      positionByYIndex.set(yIndex, position);
    }
  }

  let minPosition = Number.POSITIVE_INFINITY;
  let maxPosition = Number.NEGATIVE_INFINITY;
  for (const yIndex of visible) {
    const position = positionByYIndex.get(yIndex);
    if (position === undefined) continue;
    minPosition = Math.min(minPosition, position);
    maxPosition = Math.max(maxPosition, position);
  }

  const prefetch: number[] = [];
  const prefetchedSet = new Set<number>();
  if (
    maxPrefetch > 0 &&
    prefetchWindow > 0 &&
    Number.isFinite(minPosition) &&
    Number.isFinite(maxPosition)
  ) {
    const pushNeighbor = (position: number) => {
      if (prefetch.length >= maxPrefetch) return;
      if (position < 0 || position >= allYIndexes.length) return;
      const yIndex = allYIndexes[position];
      if (typeof yIndex !== "number") return;
      if (visibleSet.has(yIndex) || prefetchedSet.has(yIndex)) return;
      prefetchedSet.add(yIndex);
      prefetch.push(yIndex);
    };

    for (let offset = 1; offset <= prefetchWindow; offset += 1) {
      pushNeighbor(minPosition - offset);
      pushNeighbor(maxPosition + offset);
      if (prefetch.length >= maxPrefetch) break;
    }
  }

  return {
    visible,
    prefetch,
    protectedSet: new Set([...visible, ...prefetch]),
  };
}
