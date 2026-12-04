import type { SaveMigration } from './types';

export const parkHistoryMigration: SaveMigration = {
  version: 50,
  after: 'stores',
  apply(world) {
    world.economy.parkHistory.fill(null);
  },
};
