import { TRANSPARENT } from './raster';
import type { IconName } from '../../src/ui/icons';
import { colors as c, ink } from './ui-icon-canvas';
import type { IconCanvas as Art, Point } from './ui-icon-canvas';

type Drawing = (art: Art) => void;

function play(a: Art): void {
  a.shape(
    [
      [5, 3],
      [21, 11],
      [21, 13],
      [5, 21],
    ],
    c.green[2],
  );
  a.fill(
    [
      [6, 5],
      [19, 12],
      [6, 18],
    ],
    c.green[3],
  );
  a.line(
    [
      [6, 5],
      [17, 11],
    ],
    c.green[4],
  );
  a.line(
    [
      [7, 19],
      [19, 13],
    ],
    c.green[1],
  );
}

function speed(a: Art, count: number, ramp: number[]): void {
  const width = count === 3 ? 6 : count === 2 ? 9 : 15;
  const start = count === 3 ? 2 : count === 2 ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const x = start + i * width;
    a.shape(
      [
        [x, 4],
        [x + width, 11],
        [x + width, 13],
        [x, 20],
      ],
      ramp[3],
    );
    a.line(
      [
        [x + 1, 6],
        [x + width - 1, 12],
        [x + 1, 17],
      ],
      c.brass[3],
    );
    a.pixel(x + 1, 7, c.brass[4]);
  }
}

function zoom(a: Art, add: boolean): void {
  a.stroke(
    [
      [14, 14],
      [20, 20],
    ],
    c.bark,
    2,
  );
  a.ellipse(10, 10, 8, 8, ink);
  a.ellipse(10, 10, 7, 7, c.steel[4]);
  a.ellipse(10, 10, 6, 6, c.cobalt[1]);
  a.ellipse(10, 9, 5, 5, c.cobalt[4]);
  a.line(
    [
      [6, 7],
      [7, 6],
      [9, 5],
    ],
    c.glass[4],
  );
  a.rect(7, 10, 7, 2, c.glass[4]);
  if (add) a.rect(9, 8, 2, 6, c.glass[4]);
}

/** Physically mirror the arrow for the opposite camera rotation. */
function rotate(a: Art): void {
  a.shape(
    [
      [17, 7],
      [17, 3],
      [22, 8],
      [22, 13],
      [13, 15],
      [15, 11],
      [11, 8],
      [7, 9],
      [5, 12],
      [6, 16],
      [9, 18],
      [12, 18],
      [15, 16],
      [18, 19],
      [14, 22],
      [8, 22],
      [3, 19],
      [1, 15],
      [1, 10],
      [4, 6],
      [8, 4],
      [12, 4],
    ],
    c.bronze[3],
  );
  a.line(
    [
      [2, 13],
      [3, 9],
      [7, 6],
      [10, 5],
      [13, 6],
      [18, 9],
      [18, 6],
    ],
    c.brass[4],
  );
  a.line(
    [
      [2, 16],
      [5, 19],
      [9, 21],
      [13, 21],
      [16, 19],
    ],
    c.bronze[1],
  );
  a.line(
    [
      [15, 13],
      [20, 12],
    ],
    c.brass[3],
  );
}

function gear(a: Art): void {
  a.shape(
    [
      [9, 1],
      [14, 1],
      [15, 5],
      [17, 6],
      [20, 5],
      [22, 8],
      [20, 11],
      [20, 13],
      [22, 16],
      [20, 19],
      [17, 18],
      [15, 19],
      [14, 22],
      [9, 22],
      [8, 19],
      [6, 18],
      [3, 19],
      [1, 16],
      [3, 13],
      [3, 11],
      [1, 8],
      [3, 5],
      [6, 6],
      [8, 5],
    ],
    c.steel[2],
  );
  a.line(
    [
      [3, 8],
      [4, 7],
      [7, 8],
      [9, 6],
      [10, 2],
      [13, 2],
    ],
    c.linen[4],
  );
  a.line(
    [
      [10, 21],
      [13, 21],
      [14, 18],
      [17, 16],
      [20, 17],
    ],
    c.steel[0],
  );
  a.ellipse(12, 12, 6, 6, c.steel[4]);
  a.ellipse(12, 12, 5, 5, ink);
  a.oval(12, 12, 4, 4, c.brass);
  a.rect(11, 10, 2, 4, c.bronze[1]);
}

function floppy(a: Art): void {
  a.shape(
    [
      [2, 2],
      [18, 2],
      [21, 5],
      [21, 21],
      [2, 21],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [3, 20],
      [20, 20],
      [20, 6],
    ],
    c.cobalt[1],
  );
  a.line(
    [
      [3, 19],
      [3, 3],
      [18, 3],
    ],
    c.cobalt[4],
  );
  a.plate(7, 3, 10, 7, c.steel);
  a.rect(13, 4, 3, 5, c.steel[0]);
  a.rect(13, 4, 1, 5, c.linen[3]);
  a.plate(5, 13, 13, 7, c.cream);
  a.rect(5, 13, 13, 2, c.scarlet[3]);
  a.rect(7, 16, 9, 1, c.steel[2]);
  a.rect(7, 18, 6, 1, c.steel[2]);
}

function eye(a: Art): void {
  a.shape(
    [
      [1, 12],
      [5, 7],
      [9, 5],
      [15, 5],
      [19, 7],
      [22, 11],
      [22, 13],
      [18, 17],
      [14, 19],
      [9, 19],
      [5, 17],
    ],
    c.cream[2],
  );
  a.fill(
    [
      [3, 12],
      [7, 8],
      [10, 7],
      [15, 7],
      [20, 11],
      [18, 14],
      [13, 17],
      [8, 16],
    ],
    c.linen[4],
  );
  a.oval(12, 12, 5, 6, c.cobalt);
  a.ellipse(12, 12, 2, 3, ink);
  a.rect(10, 8, 2, 2, c.glass[4]);
  a.pixel(14, 15, c.cobalt[4]);
}

function map(a: Art): void {
  a.shape(
    [
      [2, 6],
      [8, 3],
      [15, 5],
      [21, 2],
      [21, 18],
      [15, 21],
      [8, 19],
      [2, 22],
    ],
    c.cream[2],
  );
  a.fill(
    [
      [3, 7],
      [8, 4],
      [8, 17],
      [3, 20],
    ],
    c.foliage[4],
  );
  a.fill(
    [
      [8, 4],
      [15, 6],
      [15, 19],
      [8, 17],
    ],
    c.green[3],
  );
  a.fill(
    [
      [15, 6],
      [20, 4],
      [20, 17],
      [15, 19],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [3, 14],
      [6, 11],
      [9, 11],
      [12, 14],
      [16, 15],
      [20, 13],
    ],
    c.cobalt[3],
    2,
  );
  a.line(
    [
      [3, 14],
      [6, 11],
      [9, 11],
      [12, 14],
      [16, 15],
      [20, 13],
    ],
    c.glass[2],
  );
  a.line(
    [
      [8, 5],
      [8, 9],
    ],
    c.green[1],
  );
  a.line(
    [
      [15, 6],
      [15, 10],
    ],
    c.green[1],
  );
  a.oval(17, 9, 4, 4, c.scarlet);
  a.line(
    [
      [17, 9],
      [17, 13],
    ],
    c.scarlet[1],
  );
  a.pixel(16, 7, c.cream[4]);
}

function dozer(a: Art): void {
  a.shape(
    [
      [3, 15],
      [14, 15],
      [16, 17],
      [16, 19],
      [14, 21],
      [3, 21],
      [1, 19],
      [1, 17],
    ],
    c.steel[0],
  );
  a.line(
    [
      [3, 16],
      [14, 16],
    ],
    c.steel[3],
  );
  for (const x of [4, 8, 12]) a.rect(x, 18, 2, 2, c.steel[2]);
  a.shape(
    [
      [4, 15],
      [4, 7],
      [6, 4],
      [12, 4],
      [14, 10],
      [16, 10],
      [16, 15],
    ],
    c.bronze[3],
  );
  a.shape(
    [
      [6, 7],
      [11, 7],
      [12, 10],
      [6, 10],
    ],
    c.cobalt[4],
  );
  a.line(
    [
      [6, 5],
      [11, 5],
    ],
    c.brass[4],
  );
  a.line(
    [
      [5, 13],
      [13, 13],
      [17, 16],
    ],
    c.brass[3],
    2,
  );
  a.shape(
    [
      [18, 11],
      [22, 12],
      [21, 17],
      [22, 21],
      [17, 21],
      [16, 18],
      [16, 15],
    ],
    c.steel[2],
  );
  a.line(
    [
      [19, 12],
      [18, 15],
      [18, 18],
      [20, 20],
    ],
    c.steel[4],
  );
}

function shovel(a: Art): void {
  a.shape(
    [
      [1, 19],
      [5, 16],
      [11, 16],
      [16, 18],
      [21, 18],
      [22, 21],
      [19, 22],
      [4, 22],
      [1, 21],
    ],
    c.earth[3],
  );
  a.line(
    [
      [3, 20],
      [5, 18],
      [7, 18],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [13, 18],
      [16, 19],
      [20, 19],
    ],
    c.bronze[2],
  );
  a.stroke(
    [
      [9, 12],
      [17, 4],
    ],
    c.timber,
    2,
  );
  a.shape(
    [
      [14, 3],
      [16, 1],
      [19, 1],
      [22, 4],
      [22, 7],
      [20, 9],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [16, 3],
      [18, 2],
      [21, 5],
    ],
    c.scarlet[4],
  );
  a.shape(
    [
      [9, 10],
      [14, 15],
      [11, 19],
      [5, 20],
      [4, 16],
      [5, 13],
    ],
    c.steel[3],
  );
  a.line(
    [
      [6, 17],
      [6, 14],
      [9, 12],
    ],
    c.linen[4],
  );
  a.line(
    [
      [6, 19],
      [10, 18],
      [12, 15],
    ],
    c.steel[1],
  );
}

function water(a: Art): void {
  a.shape(
    [
      [2, 19],
      [5, 17],
      [18, 17],
      [22, 19],
      [20, 21],
      [16, 22],
      [7, 22],
      [3, 21],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [4, 19],
      [7, 20],
      [17, 20],
      [20, 19],
    ],
    c.glass[2],
  );
  a.shape(
    [
      [12, 1],
      [15, 6],
      [18, 10],
      [19, 14],
      [17, 17],
      [14, 19],
      [9, 19],
      [6, 17],
      [5, 14],
      [6, 10],
      [9, 6],
    ],
    c.cobalt[3],
  );
  a.fill(
    [
      [12, 3],
      [14, 7],
      [17, 11],
      [17, 14],
      [14, 17],
      [9, 17],
      [7, 14],
      [7, 11],
    ],
    c.cobalt[4],
  );
  a.line(
    [
      [10, 8],
      [8, 11],
      [8, 13],
    ],
    c.glass[4],
    2,
  );
  a.line(
    [
      [9, 17],
      [13, 17],
      [16, 15],
    ],
    c.cobalt[2],
  );
}

function foliage(a: Art): void {
  a.shape(
    [
      [2, 20],
      [7, 17],
      [17, 17],
      [22, 20],
      [18, 22],
      [6, 22],
    ],
    c.foliage[2],
  );
  a.stroke(
    [
      [11, 13],
      [11, 19],
    ],
    c.bark,
  );
  a.shape(
    [
      [11, 1],
      [14, 5],
      [18, 8],
      [16, 9],
      [20, 12],
      [18, 13],
      [22, 17],
      [17, 18],
      [7, 18],
      [2, 17],
      [6, 13],
      [4, 12],
      [8, 9],
      [6, 8],
      [9, 5],
    ],
    c.green[2],
  );
  a.fill(
    [
      [11, 3],
      [14, 7],
      [12, 8],
      [14, 10],
      [12, 11],
      [16, 14],
      [13, 16],
      [5, 16],
      [8, 13],
      [6, 12],
      [10, 9],
      [8, 8],
    ],
    c.foliage[3],
  );
  a.line(
    [
      [11, 4],
      [10, 7],
      [9, 7],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [7, 12],
      [10, 11],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [6, 16],
      [10, 15],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [10, 17],
      [17, 17],
      [19, 16],
    ],
    c.green[0],
  );
  a.rect(4, 20, 2, 1, c.brass[4]);
  a.rect(18, 20, 2, 1, c.rose[4]);
}

function footpath(a: Art): void {
  a.shape(
    [
      [1, 11],
      [12, 4],
      [22, 10],
      [22, 13],
      [11, 20],
      [1, 14],
    ],
    c.earth[2],
  );
  a.shape(
    [
      [1, 11],
      [12, 4],
      [22, 10],
      [11, 17],
    ],
    c.timber[3],
  );
  a.line(
    [
      [2, 11],
      [12, 5],
      [20, 10],
    ],
    c.timber[4],
  );
  a.line(
    [
      [5, 9],
      [15, 15],
    ],
    c.bark[2],
  );
  a.line(
    [
      [9, 7],
      [19, 12],
    ],
    c.bark[2],
  );
  a.line(
    [
      [6, 14],
      [17, 7],
    ],
    c.bark[2],
  );
  a.line(
    [
      [2, 13],
      [11, 18],
      [21, 12],
    ],
    c.foliage[3],
  );
  a.line(
    [
      [12, 19],
      [21, 13],
    ],
    c.earth[1],
  );
}

const loopRail: readonly Point[] = [
  [2, 17],
  [6, 17],
  [10, 14],
  [13, 9],
  [12, 6],
  [9, 5],
  [6, 7],
  [5, 11],
  [7, 15],
  [11, 17],
  [20, 17],
];

function coaster(a: Art, badge: boolean): void {
  for (const [x, y] of [
    [4, 17],
    [11, 16],
    [18, 17],
  ])
    a.line(
      [
        [x, y],
        [x, 21],
      ],
      c.steel[1],
      2,
    );
  a.line(
    [
      [2, 21],
      [20, 21],
    ],
    c.earth[1],
  );
  a.stroke(loopRail, c.scarlet, 2);
  a.shape(
    [
      [12, 5],
      [13, 3],
      [17, 4],
      [20, 4],
      [19, 8],
      [16, 9],
      [13, 8],
    ],
    c.brass[3],
  );
  a.line(
    [
      [14, 5],
      [17, 6],
      [18, 6],
    ],
    c.brass[4],
  );
  a.rect(15, 8, 2, 2, c.steel[0]);
  if (badge) {
    a.plate(16, 13, 5, 5, c.green);
    a.rect(18, 14, 1, 3, c.linen[4]);
    a.rect(17, 15, 3, 1, c.linen[4]);
  }
}

function wheel(a: Art): void {
  a.stroke(
    [
      [6, 20],
      [11, 10],
      [16, 20],
    ],
    c.steel,
    2,
  );
  a.rect(4, 21, 16, 1, c.earth[1]);
  a.ellipse(11, 10, 9, 8, ink);
  a.ellipse(11, 10, 8, 7, c.brass[3]);
  a.ellipse(11, 10, 7, 6, c.brass[1]);
  a.ellipse(11, 10, 6, 5, TRANSPARENT);
  for (const [x, y, ramp] of [
    [10, 2, c.scarlet],
    [17, 5, c.cobalt],
    [18, 11, c.scarlet],
    [14, 16, c.mauve],
    [6, 15, c.cobalt],
    [3, 8, c.green],
  ] as const) {
    a.line(
      [
        [11, 10],
        [x + 1, y + 1],
      ],
      c.steel[2],
    );
    a.plate(x, y, 3, 3, ramp);
  }
  a.oval(11, 10, 3, 3, c.scarlet);
}

function paw(a: Art): void {
  for (const [x, y, rx, ry] of [
    [4, 9, 3, 4],
    [9, 5, 3, 4],
    [15, 5, 3, 4],
    [20, 9, 3, 4],
  ]) {
    a.oval(x, y, rx, ry, c.bronze);
    a.pixel(x, y - 1, c.brass[4]);
  }
  a.shape(
    [
      [11, 10],
      [13, 10],
      [16, 13],
      [19, 16],
      [19, 19],
      [17, 21],
      [14, 21],
      [12, 20],
      [9, 21],
      [6, 21],
      [4, 19],
      [4, 16],
      [7, 13],
    ],
    c.bronze[2],
  );
  a.fill(
    [
      [11, 11],
      [13, 11],
      [17, 15],
      [17, 18],
      [14, 19],
      [12, 18],
      [7, 19],
      [6, 17],
      [8, 14],
    ],
    c.bronze[3],
  );
  a.line(
    [
      [7, 16],
      [9, 13],
      [11, 12],
    ],
    c.brass[4],
  );
  a.line(
    [
      [7, 20],
      [11, 19],
      [15, 20],
      [17, 20],
    ],
    c.bronze[1],
  );
}

function coin(a: Art, x: number, y: number): void {
  a.oval(x, y, 6, 9, c.bronze);
  a.ellipse(x - 1, y, 4, 6, c.brass[2]);
  a.line(
    [
      [x - 4, y],
      [x - 3, y - 4],
      [x - 1, y - 5],
    ],
    c.brass[4],
  );
  a.line(
    [
      [x + 1, y - 3],
      [x - 2, y - 3],
      [x - 2, y - 1],
      [x + 1, y],
      [x + 1, y + 2],
      [x - 2, y + 2],
    ],
    c.bark[2],
  );
  a.line(
    [
      [x, y - 4],
      [x - 1, y + 3],
    ],
    c.bark[2],
  );
}

function finances(a: Art): void {
  for (const y of [18, 15, 12]) {
    a.oval(8, y, 7, 4, c.bronze);
    a.line(
      [
        [3, y],
        [5, y + 1],
        [11, y + 1],
        [13, y],
      ],
      c.brass[3],
    );
  }
  a.ellipse(8, 11, 4, 1, c.brass[4]);
  coin(a, 16, 10);
}

function flask(a: Art): void {
  a.shape(
    [
      [9, 4],
      [15, 4],
      [15, 10],
      [21, 18],
      [21, 20],
      [19, 22],
      [5, 22],
      [3, 20],
      [3, 18],
      [9, 10],
    ],
    c.glass[2],
  );
  a.fill(
    [
      [8, 14],
      [11, 15],
      [16, 13],
      [20, 19],
      [18, 21],
      [6, 21],
      [4, 19],
    ],
    c.mauve[3],
  );
  a.line(
    [
      [5, 19],
      [7, 20],
      [18, 20],
      [20, 19],
    ],
    c.mauve[1],
  );
  a.line(
    [
      [5, 18],
      [7, 15],
      [11, 16],
      [16, 14],
    ],
    c.mauve[4],
  );
  a.line(
    [
      [7, 14],
      [10, 10],
      [10, 6],
    ],
    c.glass[4],
  );
  a.rect(12, 17, 2, 2, c.glass[4]);
  a.pixel(16, 18, c.glass[2]);
  a.plate(8, 2, 8, 2, c.glass);
}

function tower(a: Art, x: number, ramp: number[]): void {
  a.plate(x, 12, 4, 8, c.cream);
  a.shape(
    [
      [x - 1, 12],
      [x + 2, 7],
      [x + 5, 12],
    ],
    ramp[3],
  );
  a.line(
    [
      [x, 11],
      [x + 2, 8],
    ],
    ramp[4],
  );
  a.rect(x + 1, 15, 2, 3, c.bark[1]);
}

function gate(a: Art, modest: boolean): void {
  const roof = modest ? c.cobalt : c.scarlet;
  a.line(
    [
      [2, 21],
      [21, 21],
    ],
    c.earth[1],
  );
  a.shape(
    [
      [4, 14],
      [5, 9],
      [9, 5],
      [14, 5],
      [18, 9],
      [19, 14],
      [16, 14],
      [14, 11],
      [9, 11],
      [7, 14],
    ],
    roof[2],
  );
  a.line(
    [
      [5, 11],
      [6, 9],
      [10, 6],
      [13, 6],
      [17, 9],
    ],
    roof[4],
  );
  a.rect(8, 8, 8, 2, c.brass[4]);
  tower(a, 3, roof);
  tower(a, 17, roof);
  a.line(
    [
      [11, 5],
      [11, 1],
    ],
    c.bark[1],
  );
  a.fill(
    [
      [12, 1],
      [18, 2],
      [12, 5],
    ],
    c.brass[3],
  );
  a.line(
    [
      [6, 20],
      [9, 18],
      [14, 18],
      [17, 20],
    ],
    c.stone[2],
  );
}

function person(a: Art, x: number, y: number, shirt: number[], skin: number[]): void {
  a.shape(
    [
      [x - 5, y + 7],
      [x - 6, y + 4],
      [x - 4, y + 1],
      [x + 4, y + 1],
      [x + 6, y + 4],
      [x + 5, y + 7],
    ],
    shirt[2],
  );
  a.line(
    [
      [x - 5, y + 5],
      [x - 3, y + 3],
      [x, y + 3],
    ],
    shirt[4],
  );
  a.oval(x, y - 2, 5, 5, skin);
  a.rect(x - 2, y - 4, 5, 4, skin[3]);
  a.pixel(x - 2, y - 3, ink);
  a.pixel(x + 2, y - 3, ink);
  a.rect(x, y, 2, 1, skin[0]);
  a.line(
    [
      [x - 3, y - 5],
      [x - 1, y - 6],
      [x + 2, y - 5],
    ],
    c.leather[2],
    2,
  );
}

function staff(a: Art): void {
  person(a, 11, 14, c.cobalt, c.skin);
  a.shape(
    [
      [4, 8],
      [5, 4],
      [9, 2],
      [13, 2],
      [17, 4],
      [18, 8],
      [15, 10],
      [7, 10],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [6, 5],
      [9, 3],
      [13, 3],
      [15, 4],
    ],
    c.cobalt[4],
  );
  a.rect(5, 8, 13, 2, c.cobalt[0]);
  a.rect(10, 5, 3, 2, c.brass[4]);
  a.line(
    [
      [8, 16],
      [11, 18],
      [14, 16],
    ],
    c.linen[4],
  );
  a.rect(11, 18, 2, 3, c.cobalt[1]);
  a.rect(14, 19, 2, 1, c.brass[3]);
}

function guests(a: Art, network: boolean): void {
  if (network) {
    a.stroke(
      [
        [6, 16],
        [12, 20],
        [18, 16],
      ],
      c.glass,
      2,
    );
    a.plate(10, 19, 4, 2, c.cobalt);
  }
  person(a, 16, 11, c.cobalt, c.cream);
  person(a, 8, network ? 12 : 14, network ? c.green : c.scarlet, c.skin);
}

function news(a: Art): void {
  a.shape(
    [
      [2, 7],
      [6, 7],
      [6, 2],
      [20, 2],
      [21, 4],
      [21, 19],
      [19, 21],
      [4, 21],
      [2, 19],
    ],
    c.cream[2],
  );
  a.rect(7, 3, 13, 16, c.cream[4]);
  a.line(
    [
      [4, 9],
      [4, 18],
      [5, 19],
    ],
    c.cream[0],
  );
  a.rect(8, 5, 11, 3, c.scarlet[3]);
  a.rect(8, 5, 11, 1, c.scarlet[4]);
  a.rect(8, 10, 5, 5, c.cobalt[3]);
  a.line(
    [
      [8, 13],
      [10, 11],
      [12, 13],
    ],
    c.glass[3],
  );
  for (const y of [10, 12, 14]) a.rect(15, y, 4, 1, c.steel[2]);
  a.rect(8, 17, 11, 1, c.steel[2]);
}

export const interfaceDrawings = {
  pause: (a) => {
    for (const x of [5, 14]) {
      a.plate(x, 3, 5, 18, c.scarlet);
      a.rect(x, 5, 1, 14, c.scarlet[4]);
      a.rect(x + 4, 5, 1, 15, c.scarlet[1]);
    }
  },
  play,
  speed: (a) => speed(a, 2, c.brass),
  fastForward: (a) => speed(a, 1, c.bronze),
  fastForwardDouble: (a) => speed(a, 2, c.bronze),
  fastForwardTriple: (a) => speed(a, 3, c.bronze),
  options: gear,
  saveLoad: floppy,
  zoomIn: (a) => zoom(a, true),
  zoomOut: (a) => zoom(a, false),
  rotateLeft: rotate,
  rotateRight: rotate,
  view: eye,
  map,
  demolish: dozer,
  land: shovel,
  water,
  scenery: foliage,
  paths: footpath,
  newRide: (a) => coaster(a, true),
  coaster: (a) => coaster(a, false),
  wheel,
  zoo: paw,
  finances,
  cash: (a) => coin(a, 12, 12),
  research: flask,
  park: (a) => gate(a, false),
  entrance: (a) => gate(a, true),
  staff,
  guests: (a) => guests(a, false),
  multiplayer: (a) => guests(a, true),
  news,
} satisfies Partial<Record<IconName, Drawing>>;
