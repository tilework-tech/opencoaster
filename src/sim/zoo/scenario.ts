export interface ZooScenario {
  enabled: boolean;
}

/** Accepts the legacy flag for scenario files and saved parks. */
export function readZooScenario(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('zoo must be an object');
  }
  const zoo = raw as Record<string, unknown>;
  if (zoo.enabled !== undefined && typeof zoo.enabled !== 'boolean') {
    throw new Error('zoo.enabled must be a boolean');
  }
  return zoo;
}
