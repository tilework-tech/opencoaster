import type { IconName } from '../../src/ui/icons';
import { colors as c } from './ui-icon-canvas';
import type { IconCanvas as Art, Point } from './ui-icon-canvas';

type Drawing = (art: Art) => void;

function station(a: Art): void {
  a.stroke(
    [
      [5, 9],
      [5, 19],
    ],
    c.timber,
  );
  a.stroke(
    [
      [17, 9],
      [17, 19],
    ],
    c.timber,
  );
  a.plate(3, 19, 18, 2, c.steel);
  a.plate(8, 13, 8, 4, c.cobalt);
  a.shape(
    [
      [2, 9],
      [11, 3],
      [14, 3],
      [22, 9],
      [22, 11],
      [2, 11],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [4, 9],
      [12, 4],
      [14, 4],
      [20, 8],
    ],
    c.scarlet[4],
  );
  a.rect(3, 9, 18, 1, c.brass[3]);
}

const turn = {
  small: [
    [5, 19],
    [5, 14],
    [7, 12],
    [20, 12],
  ],
  medium: [
    [5, 19],
    [5, 12],
    [7, 9],
    [11, 7],
    [20, 7],
  ],
  large: [
    [4, 19],
    [5, 12],
    [8, 7],
    [13, 4],
    [20, 3],
  ],
} as const;

function ties(a: Art, x: number, y: number, inverted = false): void {
  const top = inverted ? y - 4 : y;
  a.plate(x, top, 2, 4, c.steel);
}

function turnTrack(a: Art, radius: keyof typeof turn): void {
  const path = turn[radius];
  const [startX, startY] = path[0];
  const [endX, endY] = path[path.length - 1];
  ties(a, startX, startY - 2);
  a.line(
    [
      [endX, endY + 1],
      [endX, 18],
    ],
    c.steel[3],
    2,
  );
  a.stroke(path, c.scarlet, 2);
  a.rect(startX, startY, 2, 2, c.brass[4]);
}

function straight(a: Art): void {
  for (const y of [6, 10, 14, 18]) {
    a.plate(6, y, 12, 1, c.timber);
  }
  a.stroke(
    [
      [8, 3],
      [8, 20],
    ],
    c.scarlet,
  );
  a.stroke(
    [
      [15, 3],
      [15, 20],
    ],
    c.scarlet,
  );
}

function loop(a: Art): void {
  ties(a, 5, 17);
  ties(a, 18, 17);
  a.stroke(
    [
      [2, 18],
      [7, 18],
      [12, 15],
      [15, 10],
      [15, 6],
      [12, 3],
      [8, 3],
      [5, 6],
      [5, 11],
      [8, 15],
      [13, 18],
      [20, 18],
    ],
    c.scarlet,
  );
}

function sBend(a: Art): void {
  ties(a, 3, 17);
  ties(a, 19, 8);
  a.stroke(
    [
      [2, 18],
      [7, 18],
      [10, 16],
      [11, 11],
      [14, 8],
      [20, 8],
    ],
    c.scarlet,
  );
}

function spiral(a: Art, climbs: boolean): void {
  const rail: readonly Point[] = climbs
    ? [
        [2, 17],
        [7, 17],
        [13, 13],
        [16, 9],
        [14, 5],
        [9, 4],
        [6, 7],
        [8, 11],
        [14, 12],
        [20, 10],
      ]
    : [
        [2, 17],
        [6, 17],
        [11, 14],
        [13, 10],
        [12, 6],
        [8, 6],
        [7, 9],
        [10, 13],
        [15, 16],
        [20, 16],
      ];
  ties(a, 4, 17);
  ties(a, 19, climbs ? 10 : 16);
  a.stroke(rail, c.scarlet);
  if (climbs) a.rect(19, 9, 3, 2, c.brass[4]);
}

function slope(a: Art, rise: number): void {
  const leftY = 12 + rise;
  const rightY = 12 - rise;
  a.stroke(
    [
      [5, leftY + 1],
      [5, 20],
    ],
    c.steel,
  );
  a.stroke(
    [
      [18, rightY + 1],
      [18, 20],
    ],
    c.steel,
  );
  a.stroke(
    [
      [2, leftY],
      [20, rightY],
    ],
    c.scarlet,
  );
  a.rect(19, rightY, 3, 2, c.brass[4]);
}

function vertical(a: Art, up: boolean): void {
  a.stroke(
    [
      [11, 5],
      [11, 19],
    ],
    c.scarlet,
    3,
  );
  const tip = up ? 2 : 21;
  const shoulder = up ? 8 : 15;
  a.shape(
    [
      [6, shoulder],
      [12, tip],
      [18, shoulder],
    ],
    c.brass[3],
  );
  a.line(
    [
      [8, shoulder + (up ? -1 : 1)],
      [12, tip + (up ? 2 : -2)],
    ],
    c.brass[4],
  );
}

function bank(a: Art, tilt: number, inverted = false): void {
  const leftY = 10 + tilt;
  const rightY = 10 - tilt;
  ties(a, 5, leftY + (inverted ? -1 : 3), inverted);
  ties(a, 16, rightY + (inverted ? -1 : 3), inverted);
  a.shape(
    [
      [2, leftY],
      [18, rightY],
      [21, rightY + 4],
      [5, leftY + 4],
    ],
    c.steel[2],
  );
  a.stroke(
    [
      [3, leftY],
      [18, rightY],
    ],
    inverted ? c.mauve : c.scarlet,
    1,
  );
  a.stroke(
    [
      [5, leftY + 4],
      [20, rightY + 4],
    ],
    inverted ? c.mauve : c.scarlet,
    1,
  );
  a.line(
    [
      [9, leftY + 2 - Math.sign(tilt)],
      [15, rightY + 2 + Math.sign(tilt)],
    ],
    c.brass[3],
  );
}

export const trackDrawings = {
  station,
  straight,
  curveLeftSmall: (a) => turnTrack(a, 'small'),
  curveLeftMedium: (a) => turnTrack(a, 'medium'),
  curveLeftLarge: (a) => turnTrack(a, 'large'),
  curveRightSmall: (a) => turnTrack(a, 'small'),
  curveRightMedium: (a) => turnTrack(a, 'medium'),
  curveRightLarge: (a) => turnTrack(a, 'large'),
  loop,
  sBend,
  corkscrew: (a) => spiral(a, false),
  helix: (a) => spiral(a, true),
  slopeUp: (a) => slope(a, 3),
  slopeUpSteep: (a) => slope(a, 6),
  slopeUpVertical: (a) => vertical(a, true),
  slopeLevel: (a) => slope(a, 0),
  slopeDown: (a) => slope(a, -3),
  slopeDownSteep: (a) => slope(a, -6),
  slopeDownVertical: (a) => vertical(a, false),
  bankLeft: (a) => bank(a, -4),
  bankNone: (a) => bank(a, 0),
  bankRight: (a) => bank(a, 4),
  bankInverted: (a) => bank(a, 0, true),
} satisfies Partial<Record<IconName, Drawing>>;
