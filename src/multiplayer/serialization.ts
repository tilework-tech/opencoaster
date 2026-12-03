const arrays = { Int8Array, Int32Array, Uint8Array, Uint16Array, Uint32Array };

/** Preserve the worker's compact array and map interfaces across JSON boundaries. */
export function encode(value: unknown): string {
  return JSON.stringify(value, (_key: string, item: unknown) => {
    if (item instanceof Map) return { $map: [...item.entries()] };
    if (ArrayBuffer.isView(item) && !(item instanceof DataView)) {
      return { $array: item.constructor.name, data: Array.from(item as Uint8Array) };
    }
    return item;
  });
}

export function decode<T>(value: string): T {
  return JSON.parse(value, (_key, item) => {
    if (!item || typeof item !== 'object') return item;
    if (Array.isArray(item.$map)) return new Map(item.$map);
    if (Object.hasOwn(arrays, item.$array) && Array.isArray(item.data)) {
      return new arrays[item.$array as keyof typeof arrays](item.data);
    }
    return item;
  }) as T;
}
