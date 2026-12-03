import { expect, it } from 'vitest';
import { parseArgs } from './options';

it('parses the three reserved benchmark counts', () => {
  expect(parseArgs(['--animals', '500', '--exhibits', '30', '--keepers', '40'])).toMatchObject({
    animals: 500,
    exhibits: 30,
    keepers: 40,
  });
});
