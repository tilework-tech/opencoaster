import type { BenchScenarioOptions } from './scenario';

export function parseArgs(args: readonly string[]): BenchScenarioOptions & {
  ticks: number;
  warmup: number;
  strict: boolean;
} {
  const count = (name: string, fallback: number): number => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? Number(args[index + 1]) : fallback;
  };
  return {
    guests: count('guests', 5000),
    ticks: count('ticks', 400),
    warmup: count('warmup', 150),
    staff: count('staff', 100),
    litter: count('litter', 1000),
    benches: count('benches', 0),
    animals: count('animals', 0),
    exhibits: count('exhibits', 0),
    keepers: count('keepers', 0),
    tired: args.includes('--tired'),
    strict: args.includes('--strict'),
  };
}
