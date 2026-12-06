import type { ScenarioDraft } from './scenario-draft';

/** Metadata shown in the Custom Scenarios picker; world bytes are loaded on demand. */
export interface CustomScenarioMeta {
  id: string;
  name: string;
  description?: string;
  savedAt: number;
  mapWidth: number;
  mapHeight: number;
  objectiveText: string;
  startingCash: number;
  thumbnailDataUrl?: string;
}

export interface CustomScenarioRecord extends CustomScenarioMeta {
  draft: ScenarioDraft;
  worldBytes: Uint8Array;
}

export interface CustomScenarioStore {
  /** Newest first. */
  list(): Promise<CustomScenarioMeta[]>;
  get(id: string): Promise<CustomScenarioRecord | undefined>;
  put(record: CustomScenarioRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

function metaOf(record: CustomScenarioMeta): CustomScenarioMeta {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    savedAt: record.savedAt,
    mapWidth: record.mapWidth,
    mapHeight: record.mapHeight,
    objectiveText: record.objectiveText,
    startingCash: record.startingCash,
    thumbnailDataUrl: record.thumbnailDataUrl,
  };
}

function newestFirst(a: CustomScenarioMeta, b: CustomScenarioMeta): number {
  return b.savedAt - a.savedAt || a.id.localeCompare(b.id);
}

/** In-memory store with the same semantics as the IndexedDB store; used in tests and fallback. */
export function createMemoryCustomScenarioStore(): CustomScenarioStore {
  const records = new Map<string, CustomScenarioRecord>();
  return {
    async list() {
      return [...records.values()].map(metaOf).sort(newestFirst);
    },
    async get(id) {
      const record = records.get(id);
      if (!record) return undefined;
      return {
        ...record,
        draft: structuredClone(record.draft),
        worldBytes: record.worldBytes.slice(),
      };
    },
    async put(record) {
      records.set(record.id, {
        ...record,
        draft: structuredClone(record.draft),
        worldBytes: record.worldBytes.slice(),
      });
    },
    async remove(id) {
      records.delete(id);
    },
  };
}

const STORE_NAME = 'scenarios';

function requestResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Persistent IndexedDB store for custom scenarios authored in the Isometric Scenario Editor. */
export async function openIndexedDbCustomScenarioStore(
  name = 'opencoaster-custom-scenarios',
): Promise<CustomScenarioStore> {
  const db = await openDatabase(name);
  const store = (mode: IDBTransactionMode) =>
    db.transaction(STORE_NAME, mode).objectStore(STORE_NAME);
  return {
    async list() {
      const all = await requestResult(
        store('readonly').getAll() as IDBRequest<CustomScenarioRecord[]>,
      );
      return all.map(metaOf).sort(newestFirst);
    },
    async get(id) {
      return requestResult(
        store('readonly').get(id) as IDBRequest<CustomScenarioRecord | undefined>,
      );
    },
    async put(record) {
      await requestResult(store('readwrite').put(record));
    },
    async remove(id) {
      await requestResult(store('readwrite').delete(id));
    },
  };
}

export async function openCustomScenarioStore(): Promise<CustomScenarioStore> {
  try {
    return await openIndexedDbCustomScenarioStore();
  } catch {
    return createMemoryCustomScenarioStore();
  }
}
