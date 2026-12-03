export interface ZooScenario {
  enabled: boolean;
}

export function parseZooScenario(raw: unknown): ZooScenario {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('zoo must be an object');
  }
  const enabled = (raw as Record<string, unknown>).enabled;
  if (typeof enabled !== 'boolean') throw new Error('zoo.enabled must be a boolean');
  return { enabled };
}
