import { describe, expect, it } from 'vitest';
import { RideType } from '../sim/rides/ride-types';
import { PieceMode } from '../sim/track/track-types';
import { MAX_PIECES_PER_RIDE } from '../sim/track/track-store';
import { parseDesign, serializeDesign } from './format';
import type { TrackDesign } from './format';

const loop: TrackDesign = {
  name: 'Garden Loop',
  rideType: RideType.WoodenCoaster,
  pieces: [
    { piece: 'station', mode: PieceMode.Normal },
    { piece: 'flatToUp25', mode: PieceMode.ChainLift },
    { piece: 'smallRight', mode: PieceMode.Normal },
  ],
};

const file = (overrides: Record<string, unknown>) => ({
  format: 'ocdesign',
  version: 1,
  name: 'Garden Loop',
  rideType: RideType.WoodenCoaster,
  pieces: [
    ['station', 0],
    ['flat', 0],
  ],
  ...overrides,
});

describe('.ocdesign files', () => {
  it('reads back exactly the design it wrote, as text or as parsed JSON', () => {
    expect(parseDesign(serializeDesign(loop))).toEqual(loop);
    expect(parseDesign(JSON.parse(serializeDesign(loop)))).toEqual(loop);
  });

  it('round-trips test ratings in v1 and ignores unusable optional ratings', () => {
    const rated = { ...loop, ratings: { excitement: 433, intensity: 340, nausea: 122 } };
    expect(parseDesign(serializeDesign(rated))).toEqual(rated);
    expect(
      parseDesign({
        ...JSON.parse(serializeDesign(rated)),
        ratings: { ...rated.ratings, nausea: -1 },
      }),
    ).toEqual(loop);
  });

  it('reads the piece list as [name, mode] pairs', () => {
    expect(parseDesign(file({}))).toEqual({
      name: 'Garden Loop',
      rideType: RideType.WoodenCoaster,
      pieces: [
        { piece: 'station', mode: PieceMode.Normal },
        { piece: 'flat', mode: PieceMode.Normal },
      ],
    });
  });

  it.each([
    ['text that is not JSON', 'not json', /JSON/],
    ['another format', file({ format: 'td6' }), /format/],
    ['a newer version', file({ version: 2 }), /version/],
    ['a blank name', file({ name: '   ' }), /name/],
    ['a ride type that has no track', file({ rideType: RideType.MerryGoRound }), /ride type/],
    ['an unknown ride type', file({ rideType: 9999 }), /ride type/],
    [
      'an unknown piece',
      file({
        pieces: [
          ['station', 0],
          ['warpDrive', 0],
        ],
      }),
      /warpDrive/,
    ],
    [
      'an unknown mode',
      file({
        pieces: [
          ['station', 0],
          ['flat', 99],
        ],
      }),
      /mode/,
    ],
    [
      'a lift mode on a piece that cannot carry one',
      file({
        pieces: [
          ['station', 0],
          ['smallRight', 1],
        ],
      }),
      /smallRight/,
    ],
    ['no pieces', file({ pieces: [] }), /piece/],
    [
      'a circuit that does not start at a station',
      file({
        pieces: [
          ['flat', 0],
          ['station', 0],
        ],
      }),
      /station/,
    ],
    [
      'more pieces than a ride may hold',
      file({ pieces: [['station', 0], ...Array(MAX_PIECES_PER_RIDE).fill(['flat', 0])] }),
      /pieces/,
    ],
  ])('refuses %s', (_label, input, reason) => {
    expect(() => parseDesign(input)).toThrow(reason);
  });

  it('accepts a design as long as a ride may hold', () => {
    const pieces = [['station', 0], ...Array(MAX_PIECES_PER_RIDE - 1).fill(['flat', 0])];
    expect(parseDesign(file({ pieces })).pieces).toHaveLength(MAX_PIECES_PER_RIDE);
  });
});
