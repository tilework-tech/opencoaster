import { TRANSPARENT } from './raster';
import type { IconName } from '../../src/ui/icons';
import { colors as c, ink } from './ui-icon-canvas';
import type { IconCanvas as Art } from './ui-icon-canvas';

type Drawing = (art: Art) => void;

function flower(a: Art): void {
  a.stroke(
    [
      [12, 10],
      [11, 20],
    ],
    c.green,
  );
  a.shape(
    [
      [11, 19],
      [6, 18],
      [3, 13],
      [8, 14],
    ],
    c.green[3],
  );
  a.shape(
    [
      [11, 21],
      [14, 16],
      [19, 14],
      [18, 18],
      [15, 21],
    ],
    c.foliage[3],
  );
  for (const [x, y] of [
    [12, 5],
    [7, 7],
    [17, 7],
    [9, 12],
    [15, 12],
  ])
    a.oval(x, y, 4, 4, c.rose);
  a.oval(12, 9, 4, 4, c.brass);
  a.rect(11, 7, 2, 2, c.brass[4]);
}

function shelter(a: Art): void {
  a.stroke(
    [
      [5, 12],
      [5, 20],
    ],
    c.timber,
  );
  a.stroke(
    [
      [17, 12],
      [17, 20],
    ],
    c.timber,
  );
  a.shape(
    [
      [2, 12],
      [8, 5],
      [15, 3],
      [22, 9],
      [22, 12],
      [9, 15],
      [2, 14],
    ],
    c.scarlet[2],
  );
  a.fill(
    [
      [3, 12],
      [9, 6],
      [15, 4],
      [19, 8],
      [9, 11],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [4, 11],
      [10, 9],
      [18, 7],
    ],
    c.scarlet[4],
  );
  a.line(
    [
      [4, 13],
      [9, 13],
      [21, 10],
    ],
    c.brass[3],
  );
  a.line(
    [
      [6, 20],
      [16, 18],
    ],
    c.stone[2],
  );
}

function bench(a: Art): void {
  a.stroke(
    [
      [5, 12],
      [5, 20],
    ],
    c.steel,
  );
  a.stroke(
    [
      [17, 9],
      [17, 17],
    ],
    c.steel,
  );
  a.shape(
    [
      [4, 8],
      [17, 4],
      [18, 9],
      [5, 14],
    ],
    c.bark[3],
  );
  a.line(
    [
      [5, 9],
      [16, 5],
    ],
    c.timber[4],
  );
  a.line(
    [
      [6, 12],
      [16, 8],
    ],
    c.bark[1],
  );
  a.shape(
    [
      [3, 14],
      [17, 10],
      [21, 13],
      [21, 15],
      [7, 20],
      [3, 17],
    ],
    c.bark[2],
  );
  a.fill(
    [
      [4, 14],
      [17, 11],
      [20, 13],
      [7, 17],
    ],
    c.timber[3],
  );
  a.line(
    [
      [7, 17],
      [20, 13],
    ],
    c.timber[4],
  );
}

function bin(a: Art): void {
  a.shape(
    [
      [5, 8],
      [18, 8],
      [17, 19],
      [15, 21],
      [8, 21],
      [6, 19],
    ],
    c.green[2],
  );
  a.line(
    [
      [8, 10],
      [9, 19],
    ],
    c.foliage[4],
  );
  a.line(
    [
      [12, 10],
      [12, 20],
    ],
    c.green[3],
  );
  a.line(
    [
      [16, 10],
      [15, 19],
    ],
    c.green[0],
  );
  a.plate(4, 7, 15, 3, c.green);
  a.plate(9, 4, 5, 2, c.steel);
}

function lamp(a: Art): void {
  a.plate(7, 20, 10, 1, c.steel);
  a.stroke(
    [
      [11, 10],
      [11, 20],
    ],
    c.steel,
  );
  a.shape(
    [
      [7, 6],
      [16, 6],
      [15, 12],
      [9, 12],
    ],
    c.brass[3],
  );
  a.rect(10, 7, 3, 4, c.brass[4]);
  a.rect(11, 7, 1, 3, c.linen[4]);
  a.line(
    [
      [14, 7],
      [14, 11],
    ],
    c.bronze[2],
  );
  a.shape(
    [
      [6, 6],
      [10, 2],
      [13, 2],
      [17, 6],
    ],
    c.steel[3],
  );
  a.line(
    [
      [8, 5],
      [10, 3],
      [13, 3],
    ],
    c.steel[4],
  );
}

function carousel(a: Art): void {
  a.plate(3, 19, 18, 2, c.cobalt);
  for (const x of [5, 11, 17]) {
    a.line(
      [
        [x, 10],
        [x, 19],
      ],
      c.brass[1],
    );
    a.line(
      [
        [x + 1, 10],
        [x + 1, 18],
      ],
      c.brass[4],
    );
    a.shape(
      [
        [x - 2, 16],
        [x + 1, 16],
        [x + 1, 13],
        [x + 3, 14],
        [x + 3, 17],
        [x, 18],
        [x - 2, 18],
      ],
      c.cream[3],
    );
  }
  a.shape(
    [
      [2, 10],
      [9, 5],
      [12, 2],
      [15, 5],
      [22, 10],
      [21, 12],
      [3, 12],
    ],
    c.scarlet[3],
  );
  a.fill(
    [
      [12, 3],
      [14, 8],
      [16, 11],
      [8, 11],
      [10, 7],
    ],
    c.cream[3],
  );
  a.line(
    [
      [4, 10],
      [20, 10],
    ],
    c.scarlet[4],
  );
  for (const x of [4, 8, 12, 16, 20]) a.pixel(x, 11, c.brass[4]);
}

function rideCar(a: Art): void {
  a.stroke(
    [
      [2, 20],
      [20, 20],
    ],
    c.steel,
  );
  a.oval(6, 17, 3, 3, c.steel);
  a.oval(17, 17, 3, 3, c.steel);
  a.plate(5, 5, 4, 6, c.scarlet);
  a.plate(11, 3, 5, 8, c.scarlet);
  a.shape(
    [
      [2, 10],
      [12, 10],
      [16, 8],
      [21, 8],
      [22, 11],
      [20, 16],
      [5, 17],
      [2, 14],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [3, 11],
      [12, 11],
      [16, 9],
      [20, 9],
    ],
    c.scarlet[4],
  );
  a.line(
    [
      [6, 14],
      [18, 13],
    ],
    c.brass[4],
  );
  a.rect(18, 11, 3, 1, c.cream[4]);
}

function dropTower(a: Art): void {
  a.plate(4, 20, 15, 1, c.stone);
  a.stroke(
    [
      [10, 4],
      [10, 20],
    ],
    c.steel,
    3,
  );
  a.plate(9, 3, 6, 3, c.brass);
  for (const y of [8, 12, 16])
    a.line(
      [
        [10, y],
        [13, y - 2],
      ],
      c.steel[0],
    );
  a.plate(4, 13, 16, 5, c.scarlet);
  a.rect(6, 14, 4, 2, c.cobalt[1]);
  a.rect(14, 14, 4, 2, c.cobalt[1]);
  a.rect(6, 17, 12, 1, c.brass[4]);
}

function train(a: Art): void {
  a.oval(6, 18, 3, 3, c.steel);
  a.oval(17, 18, 3, 3, c.steel);
  a.plate(3, 7, 8, 10, c.cobalt);
  a.plate(11, 11, 9, 6, c.scarlet);
  a.plate(2, 4, 10, 2, c.steel);
  a.plate(16, 6, 3, 5, c.steel);
  a.rect(5, 8, 4, 4, c.glass[2]);
  a.line(
    [
      [5, 9],
      [7, 8],
    ],
    c.glass[4],
  );
  a.line(
    [
      [4, 15],
      [19, 15],
    ],
    c.brass[4],
  );
  a.shape(
    [
      [19, 15],
      [22, 19],
      [18, 20],
    ],
    c.steel[3],
  );
}

function waves(a: Art): void {
  a.line(
    [
      [2, 19],
      [6, 20],
      [10, 19],
      [14, 20],
      [18, 19],
      [21, 19],
    ],
    c.cobalt[3],
    2,
  );
  a.line(
    [
      [4, 21],
      [8, 22],
      [13, 21],
      [17, 22],
      [20, 21],
    ],
    c.glass[0],
  );
}

function sailboat(a: Art): void {
  waves(a);
  a.line(
    [
      [11, 2],
      [11, 16],
    ],
    c.bark[1],
    2,
  );
  a.shape(
    [
      [12, 3],
      [20, 13],
      [13, 13],
    ],
    c.cream[3],
  );
  a.line(
    [
      [13, 5],
      [18, 12],
      [14, 12],
    ],
    c.linen[4],
  );
  a.shape(
    [
      [10, 5],
      [10, 13],
      [4, 13],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [9, 7],
      [6, 12],
    ],
    c.glass[2],
  );
  a.shape(
    [
      [2, 15],
      [22, 15],
      [19, 19],
      [6, 19],
    ],
    c.scarlet[3],
  );
  a.rect(4, 16, 16, 1, c.scarlet[4]);
}

function ship(a: Art): void {
  a.stroke(
    [
      [3, 19],
      [10, 5],
      [14, 5],
      [20, 19],
    ],
    c.steel,
  );
  a.line(
    [
      [3, 21],
      [21, 21],
    ],
    c.earth[1],
  );
  a.stroke(
    [
      [12, 5],
      [14, 13],
    ],
    c.brass,
  );
  a.shape(
    [
      [4, 13],
      [8, 15],
      [16, 14],
      [21, 9],
      [21, 13],
      [18, 18],
      [9, 19],
      [6, 17],
    ],
    c.bark[3],
  );
  a.line(
    [
      [7, 16],
      [11, 17],
      [17, 16],
      [20, 13],
    ],
    c.brass[3],
  );
  a.line(
    [
      [9, 18],
      [16, 17],
    ],
    c.scarlet[3],
  );
}

function iceCream(a: Art): void {
  a.shape(
    [
      [6, 10],
      [18, 10],
      [13, 22],
      [11, 22],
    ],
    c.bronze[3],
  );
  a.line(
    [
      [8, 13],
      [14, 18],
    ],
    c.bronze[1],
  );
  a.line(
    [
      [9, 16],
      [14, 12],
    ],
    c.brass[3],
  );
  a.line(
    [
      [11, 19],
      [15, 16],
    ],
    c.bronze[1],
  );
  a.oval(13, 8, 7, 6, c.rose);
  a.line(
    [
      [8, 7],
      [10, 4],
      [13, 4],
    ],
    c.rose[4],
  );
  a.rect(9, 11, 7, 2, c.rose[3]);
  a.rect(16, 8, 2, 1, c.cream[4]);
}

function drink(a: Art): void {
  a.stroke(
    [
      [13, 9],
      [16, 3],
      [19, 3],
    ],
    c.scarlet,
  );
  a.shape(
    [
      [5, 8],
      [18, 8],
      [16, 21],
      [8, 21],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [7, 10],
      [9, 19],
    ],
    c.cobalt[4],
  );
  a.line(
    [
      [17, 11],
      [15, 19],
      [10, 20],
    ],
    c.cobalt[1],
  );
  a.plate(5, 7, 13, 2, c.cream);
  a.shape(
    [
      [9, 14],
      [14, 12],
      [14, 17],
      [11, 18],
    ],
    c.brass[3],
  );
}

function facilities(a: Art): void {
  a.shape(
    [
      [2, 4],
      [19, 4],
      [22, 7],
      [22, 19],
      [5, 21],
      [2, 18],
    ],
    c.cobalt[2],
  );
  a.rect(4, 6, 15, 12, c.cobalt[3]);
  a.line(
    [
      [3, 17],
      [3, 5],
      [18, 5],
    ],
    c.cobalt[4],
  );
  a.line(
    [
      [5, 9],
      [6, 15],
      [8, 12],
      [10, 15],
      [11, 9],
    ],
    c.cream[4],
  );
  a.line(
    [
      [18, 9],
      [14, 9],
      [14, 15],
      [18, 15],
    ],
    c.cream[4],
  );
}

function chart(a: Art): void {
  a.plate(3, 4, 17, 16, c.cream);
  a.rect(5, 7, 13, 10, c.linen[4]);
  a.rect(6, 13, 3, 4, c.cobalt[3]);
  a.rect(10, 10, 3, 7, c.green[3]);
  a.rect(14, 8, 3, 9, c.scarlet[3]);
  a.line(
    [
      [6, 17],
      [17, 17],
    ],
    c.steel[1],
  );
  a.rect(6, 13, 3, 1, c.cobalt[4]);
  a.rect(10, 10, 3, 1, c.green[4]);
  a.rect(14, 8, 3, 1, c.scarlet[4]);
}

function megaphone(a: Art): void {
  a.stroke(
    [
      [7, 12],
      [9, 20],
    ],
    c.steel,
  );
  a.shape(
    [
      [2, 10],
      [8, 10],
      [18, 4],
      [18, 18],
      [8, 14],
      [2, 14],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [3, 11],
      [8, 11],
      [16, 6],
    ],
    c.scarlet[4],
  );
  a.line(
    [
      [8, 13],
      [16, 16],
    ],
    c.scarlet[1],
  );
  a.oval(18, 11, 3, 7, c.cream);
  a.ellipse(18, 11, 1, 4, c.scarlet[0]);
  a.line(
    [
      [20, 5],
      [22, 3],
    ],
    c.bronze[3],
  );
  a.line(
    [
      [21, 11],
      [22, 11],
    ],
    c.brass[2],
  );
}

function bag(a: Art): void {
  a.stroke(
    [
      [8, 8],
      [8, 4],
      [10, 2],
      [14, 2],
      [16, 4],
      [16, 8],
    ],
    c.timber,
  );
  a.shape(
    [
      [4, 7],
      [18, 7],
      [21, 10],
      [21, 19],
      [18, 22],
      [3, 22],
    ],
    c.bronze[3],
  );
  a.fill(
    [
      [17, 8],
      [20, 10],
      [20, 19],
      [17, 21],
    ],
    c.bronze[1],
  );
  a.line(
    [
      [4, 20],
      [5, 8],
      [16, 8],
    ],
    c.brass[4],
  );
  a.plate(8, 12, 6, 5, c.cream);
  a.rect(10, 14, 2, 1, c.rose[2]);
}

function thought(a: Art): void {
  a.shape(
    [
      [5, 3],
      [17, 3],
      [21, 6],
      [22, 11],
      [20, 15],
      [16, 17],
      [12, 17],
      [6, 22],
      [7, 17],
      [3, 15],
      [1, 11],
      [2, 6],
    ],
    c.cream[2],
  );
  a.fill(
    [
      [5, 4],
      [17, 4],
      [20, 7],
      [20, 11],
      [17, 15],
      [6, 15],
      [3, 12],
      [3, 7],
    ],
    c.cream[4],
  );
  for (const x of [5, 10, 15]) {
    a.rect(x, 8, 3, 3, c.mauve[2]);
    a.rect(x, 8, 3, 1, c.mauve[4]);
  }
}

function award(a: Art): void {
  a.stroke(
    [
      [6, 6],
      [2, 6],
      [3, 10],
      [8, 12],
    ],
    c.bronze,
    1,
  );
  a.stroke(
    [
      [17, 6],
      [21, 6],
      [20, 10],
      [15, 12],
    ],
    c.bronze,
    1,
  );
  a.plate(10, 13, 3, 6, c.brass);
  a.plate(6, 19, 11, 2, c.bark);
  a.shape(
    [
      [5, 3],
      [18, 3],
      [17, 10],
      [14, 14],
      [9, 14],
      [6, 10],
    ],
    c.brass[3],
  );
  a.line(
    [
      [6, 4],
      [17, 4],
    ],
    c.brass[4],
  );
  a.line(
    [
      [8, 5],
      [9, 11],
      [11, 12],
    ],
    c.brass[4],
  );
  a.line(
    [
      [16, 7],
      [15, 11],
      [13, 13],
    ],
    c.bronze[2],
  );
}

function hammer(a: Art): void {
  a.stroke(
    [
      [4, 19],
      [14, 9],
    ],
    c.timber,
    3,
  );
  a.shape(
    [
      [10, 5],
      [13, 2],
      [18, 3],
      [22, 7],
      [22, 10],
      [18, 14],
      [13, 9],
      [9, 9],
    ],
    c.steel[3],
  );
  a.fill(
    [
      [14, 4],
      [17, 4],
      [21, 8],
      [18, 11],
      [13, 7],
    ],
    c.steel[4],
  );
  a.line(
    [
      [14, 8],
      [17, 11],
      [19, 10],
    ],
    c.steel[1],
  );
  a.line(
    [
      [12, 5],
      [15, 3],
      [18, 4],
    ],
    c.linen[4],
  );
}

function pin(a: Art): void {
  a.stroke(
    [
      [6, 18],
      [13, 11],
    ],
    c.steel,
    1,
  );
  a.shape(
    [
      [8, 9],
      [10, 7],
      [13, 8],
      [16, 5],
      [16, 3],
      [19, 3],
      [21, 5],
      [21, 8],
      [19, 8],
      [16, 11],
      [17, 14],
      [15, 16],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [10, 9],
      [13, 10],
      [18, 5],
    ],
    c.scarlet[4],
  );
  a.line(
    [
      [16, 13],
      [15, 14],
      [12, 11],
    ],
    c.scarlet[1],
  );
}

function close(a: Art): void {
  a.shape(
    [
      [3, 6],
      [6, 3],
      [12, 9],
      [18, 3],
      [21, 6],
      [15, 12],
      [21, 18],
      [18, 21],
      [12, 15],
      [6, 21],
      [3, 18],
      [9, 12],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [5, 6],
      [6, 5],
      [12, 11],
      [18, 5],
    ],
    c.scarlet[4],
    2,
  );
  a.line(
    [
      [5, 18],
      [10, 13],
    ],
    c.scarlet[4],
  );
}

function speaker(a: Art): void {
  a.shape(
    [
      [2, 9],
      [6, 9],
      [13, 4],
      [13, 20],
      [6, 15],
      [2, 15],
    ],
    c.cobalt[3],
  );
  a.line(
    [
      [3, 10],
      [7, 10],
      [12, 6],
    ],
    c.glass[4],
  );
  a.line(
    [
      [3, 14],
      [7, 14],
      [12, 18],
    ],
    c.cobalt[1],
  );
  a.stroke(
    [
      [16, 9],
      [18, 12],
      [16, 15],
    ],
    c.brass,
    1,
  );
  a.line(
    [
      [18, 5],
      [21, 8],
      [22, 12],
      [21, 16],
      [18, 19],
    ],
    c.bronze[2],
  );
}

function info(a: Art): void {
  a.oval(12, 12, 10, 10, c.cobalt);
  a.line(
    [
      [4, 10],
      [6, 6],
      [9, 4],
    ],
    c.glass[3],
  );
  a.rect(11, 6, 3, 3, c.brass[4]);
  a.rect(10, 11, 4, 2, c.cream[4]);
  a.rect(11, 12, 3, 5, c.cream[4]);
  a.rect(9, 17, 7, 1, c.cream[4]);
}

function locate(a: Art): void {
  a.ellipse(12, 12, 8, 8, ink);
  a.ellipse(12, 12, 7, 7, c.scarlet[3]);
  a.ellipse(12, 12, 5, 5, TRANSPARENT);
  for (const [x, y, w, h] of [
    [11, 2, 3, 7],
    [11, 16, 3, 6],
    [2, 11, 7, 3],
    [16, 11, 6, 3],
  ])
    a.plate(x, y, w, h, c.scarlet);
  a.oval(12, 12, 2, 2, c.brass);
}

function arrow(a: Art, vertical: boolean): void {
  const right = [
    [3, 9],
    [13, 9],
    [13, 4],
    [21, 12],
    [13, 20],
    [13, 15],
    [3, 15],
  ] as const;
  const points = vertical ? right.map(([x, y]) => [y, 24 - x] as const) : right;
  const ramp = vertical ? c.brass : c.cobalt;
  a.shape(points, ramp[3]);
  a.line(
    vertical
      ? [
          [10, 17],
          [10, 10],
          [7, 10],
          [12, 5],
        ]
      : [
          [4, 10],
          [14, 10],
          [14, 6],
          [19, 11],
        ],
    ramp[4],
  );
}

function cross(a: Art, plus: boolean): void {
  const points = plus
    ? ([
        [4, 9],
        [9, 9],
        [9, 4],
        [14, 4],
        [14, 9],
        [19, 9],
        [19, 14],
        [14, 14],
        [14, 19],
        [9, 19],
        [9, 14],
        [4, 14],
      ] as const)
    : ([
        [4, 9],
        [19, 9],
        [19, 14],
        [4, 14],
      ] as const);
  const ramp = plus ? c.green : c.scarlet;
  a.shape(points, ramp[3]);
  a.rect(5, 10, 13, 1, ramp[4]);
  if (plus) a.rect(10, 5, 1, 12, ramp[4]);
}

function sun(a: Art): void {
  for (const [x, y] of [
    [12, 2],
    [19, 5],
    [22, 12],
    [19, 19],
    [12, 22],
    [5, 19],
    [2, 12],
    [5, 5],
  ])
    a.line(
      [
        [12, 12],
        [x, y],
      ],
      c.bronze[3],
      2,
    );
  a.oval(12, 12, 7, 7, c.brass);
  a.line(
    [
      [8, 11],
      [9, 9],
      [11, 8],
    ],
    c.brass[4],
  );
}

function cloud(a: Art, weather: 'cloud' | 'rain' | 'storm'): void {
  const rain = weather !== 'cloud';
  const y = rain ? 0 : 3;
  const points = (coordinates: readonly (readonly [number, number])[]) =>
    coordinates.map(([x, row]) => [x, row + y] as const);
  a.shape(
    points([
      [2, 13],
      [2, 10],
      [5, 8],
      [7, 8],
      [9, 4],
      [13, 3],
      [16, 5],
      [18, 8],
      [20, 8],
      [22, 10],
      [22, 13],
      [19, 15],
      [5, 15],
    ]),
    weather === 'storm' ? c.steel[2] : c.linen[2],
  );
  a.fill(
    points([
      [3, 11],
      [6, 9],
      [8, 9],
      [10, 5],
      [13, 4],
      [16, 7],
      [17, 9],
      [20, 9],
      [21, 12],
      [18, 13],
      [6, 13],
    ]),
    weather === 'storm' ? c.steel[4] : c.linen[4],
  );
  if (rain)
    for (const x of [6, 12, 18])
      a.line(
        [
          [x, 16],
          [x - 2, 20],
        ],
        c.cobalt[3],
        2,
      );
  if (weather === 'storm')
    a.shape(
      [
        [13, 12],
        [18, 12],
        [15, 16],
        [18, 16],
        [11, 22],
        [13, 17],
        [10, 17],
      ],
      c.brass[3],
    );
}

function handyman(a: Art): void {
  a.stroke(
    [
      [17, 3],
      [9, 13],
    ],
    c.timber,
    2,
  );
  a.shape(
    [
      [5, 13],
      [13, 12],
      [15, 15],
      [11, 21],
      [3, 19],
    ],
    c.brass[2],
  );
  a.fill(
    [
      [6, 14],
      [12, 14],
      [10, 20],
      [4, 18],
    ],
    c.brass[3],
  );
  a.line(
    [
      [7, 13],
      [13, 14],
    ],
    c.cobalt[3],
    2,
  );
  a.line(
    [
      [5, 18],
      [7, 15],
    ],
    c.brass[4],
  );
  a.line(
    [
      [8, 19],
      [10, 16],
    ],
    c.bronze[2],
  );
}

function mechanic(a: Art): void {
  a.stroke(
    [
      [5, 18],
      [14, 9],
    ],
    c.steel,
    3,
  );
  a.oval(16, 7, 5, 5, c.steel);
  a.shape(
    [
      [16, 4],
      [21, 3],
      [21, 7],
      [17, 8],
    ],
    TRANSPARENT,
  );
  a.line(
    [
      [15, 4],
      [17, 8],
      [20, 7],
    ],
    ink,
  );
  a.oval(6, 18, 3, 3, c.steel);
  a.rect(5, 17, 2, 2, c.cobalt[2]);
}

function security(a: Art): void {
  a.shape(
    [
      [4, 4],
      [12, 2],
      [20, 4],
      [19, 13],
      [12, 21],
      [5, 13],
    ],
    c.cobalt[2],
  );
  a.fill(
    [
      [6, 5],
      [12, 4],
      [18, 5],
      [17, 12],
      [12, 19],
      [7, 12],
    ],
    c.brass[3],
  );
  a.line(
    [
      [6, 6],
      [12, 4],
      [17, 6],
    ],
    c.brass[4],
  );
  a.rect(11, 7, 2, 7, c.cobalt[2]);
  a.rect(9, 9, 6, 2, c.cobalt[2]);
  a.pixel(11, 9, c.brass[4]);
}

function entertainer(a: Art): void {
  a.shape(
    [
      [3, 15],
      [5, 6],
      [11, 10],
      [12, 3],
      [14, 10],
      [19, 6],
      [21, 15],
      [18, 19],
      [6, 19],
    ],
    c.scarlet[3],
  );
  a.fill(
    [
      [12, 4],
      [14, 11],
      [19, 7],
      [20, 15],
      [12, 15],
    ],
    c.cobalt[3],
  );
  a.plate(5, 16, 14, 3, c.brass);
  a.oval(4, 6, 2, 2, c.brass);
  a.oval(12, 3, 2, 2, c.brass);
  a.oval(20, 6, 2, 2, c.brass);
}

function zookeeper(a: Art): void {
  a.shape(
    [
      [5, 13],
      [7, 6],
      [12, 4],
      [17, 6],
      [19, 13],
    ],
    c.cream[2],
  );
  a.fill(
    [
      [7, 12],
      [8, 7],
      [12, 5],
      [16, 7],
      [17, 12],
    ],
    c.cream[3],
  );
  a.line(
    [
      [8, 7],
      [12, 5],
      [15, 6],
    ],
    c.cream[4],
  );
  a.plate(3, 13, 18, 3, c.timber);
  a.rect(6, 11, 12, 2, c.green[2]);
  a.oval(12, 10, 3, 2, c.foliage);
}

function barrier(a: Art): void {
  a.plate(3, 6, 4, 14, c.bark);
  a.plate(10, 5, 4, 15, c.bark);
  a.plate(17, 6, 4, 14, c.bark);
  a.plate(2, 9, 20, 3, c.timber);
  a.plate(2, 15, 20, 3, c.timber);
  a.line(
    [
      [3, 9],
      [20, 9],
    ],
    c.timber[4],
  );
}

function zooGate(a: Art): void {
  a.plate(3, 6, 3, 15, c.bark);
  a.plate(18, 6, 3, 15, c.bark);
  a.plate(2, 4, 20, 3, c.timber);
  a.plate(6, 9, 12, 10, c.steel);
  a.rect(8, 10, 2, 8, c.steel[1]);
  a.rect(12, 10, 2, 8, c.steel[1]);
  a.rect(15, 13, 2, 2, c.brass[4]);
}

function biomeBrush(a: Art): void {
  a.stroke(
    [
      [18, 4],
      [11, 11],
    ],
    c.bark,
    3,
  );
  a.plate(8, 10, 5, 4, c.steel);
  a.shape(
    [
      [8, 13],
      [12, 14],
      [9, 20],
      [3, 20],
      [4, 15],
    ],
    c.foliage[3],
  );
  a.line(
    [
      [5, 16],
      [8, 15],
      [7, 19],
    ],
    c.foliage[4],
  );
  a.rect(13, 18, 6, 3, c.brass[3]);
  a.line(
    [
      [13, 18],
      [18, 18],
    ],
    c.foliage[3],
  );
}

function habitatOverlay(a: Art): void {
  a.shape(
    [
      [12, 3],
      [21, 10],
      [12, 17],
      [3, 10],
    ],
    c.foliage[3],
  );
  a.fill(
    [
      [12, 4],
      [19, 10],
      [12, 10],
    ],
    c.brass[3],
  );
  a.fill(
    [
      [12, 10],
      [19, 10],
      [12, 16],
    ],
    c.scarlet[3],
  );
  a.line(
    [
      [7, 7],
      [16, 13],
    ],
    ink,
  );
  a.line(
    [
      [16, 7],
      [7, 13],
    ],
    ink,
  );
  a.line(
    [
      [4, 15],
      [12, 21],
      [20, 15],
    ],
    c.cobalt[3],
    2,
  );
}

function rename(a: Art): void {
  a.plate(3, 15, 18, 5, c.cream);
  a.rect(5, 17, 8, 1, c.steel[1]);
  a.shape(
    [
      [16, 3],
      [20, 7],
      [11, 16],
      [6, 17],
      [7, 12],
    ],
    c.brass[3],
  );
  a.line(
    [
      [8, 12],
      [16, 4],
    ],
    c.brass[4],
  );
  a.shape(
    [
      [16, 3],
      [20, 7],
      [18, 9],
      [14, 5],
    ],
    c.rose[3],
  );
  a.pixel(7, 16, ink);
}

function patrol(a: Art): void {
  a.shape(
    [
      [12, 5],
      [21, 12],
      [12, 19],
      [3, 12],
    ],
    c.cobalt[3],
  );
  a.fill(
    [
      [12, 6],
      [16, 9],
      [12, 12],
      [8, 9],
    ],
    c.linen[4],
  );
  a.fill(
    [
      [12, 12],
      [16, 15],
      [12, 18],
      [8, 15],
    ],
    c.linen[4],
  );
  a.stroke(
    [
      [12, 4],
      [12, 12],
    ],
    c.timber,
  );
  a.shape(
    [
      [12, 3],
      [19, 5],
      [12, 8],
    ],
    c.scarlet[3],
  );
}

function flatten(a: Art): void {
  a.shape(
    [
      [3, 15],
      [12, 10],
      [21, 15],
      [12, 20],
    ],
    c.foliage[3],
  );
  a.plate(4, 6, 16, 4, c.brass);
  a.rect(10, 7, 4, 2, c.glass[4]);
  a.line(
    [
      [12, 11],
      [12, 14],
    ],
    c.scarlet[3],
    2,
  );
}

function smooth(a: Art): void {
  a.shape(
    [
      [2, 17],
      [6, 11],
      [12, 9],
      [18, 11],
      [22, 17],
      [22, 20],
      [2, 20],
    ],
    c.foliage[2],
  );
  a.line(
    [
      [3, 16],
      [7, 11],
      [12, 9],
      [17, 11],
      [21, 16],
    ],
    c.foliage[4],
    2,
  );
  a.stroke(
    [
      [5, 6],
      [12, 4],
      [19, 6],
    ],
    c.glass,
  );
}

function pickup(a: Art): void {
  a.stroke(
    [
      [11, 3],
      [11, 9],
    ],
    c.steel,
    2,
  );
  a.shape(
    [
      [5, 9],
      [17, 9],
      [19, 15],
      [15, 20],
      [14, 14],
      [9, 14],
      [8, 20],
      [4, 15],
    ],
    c.brass[3],
  );
  a.line(
    [
      [6, 10],
      [16, 10],
    ],
    c.brass[4],
  );
  a.oval(12, 17, 3, 3, c.scarlet);
}

function help(a: Art): void {
  a.oval(12, 12, 9, 9, c.cobalt);
  a.line(
    [
      [9, 8],
      [11, 6],
      [14, 6],
      [15, 8],
      [14, 10],
      [12, 12],
      [12, 14],
    ],
    c.cream[4],
    2,
  );
  a.rect(11, 16, 2, 2, c.cream[4]);
}

export const toolDrawings = {
  flower,
  shelter,
  bench,
  bin,
  lamp,
  carousel,
  rides: rideCar,
  twist: dropTower,
  transport: train,
  boat: sailboat,
  ship,
  food: iceCream,
  drink,
  toilet: facilities,
  chart,
  megaphone,
  bag,
  thought,
  award,
  build: hammer,
  pin,
  close,
  sound: speaker,
  info,
  locate,
  handyman,
  mechanic,
  security,
  entertainer,
  zookeeper,
  barrier,
  zooGate,
  biomeBrush,
  habitatOverlay,
  rename,
  patrol,
  flatten,
  smooth,
  pickup,
  help,
  eyedropper: (a) => {
    // Crisp angled pipette: rubber bulb top-right, collar, glass barrel, paint droplet tip bottom-left.
    a.shape(
      [
        [15, 3],
        [20, 3],
        [21, 5],
        [21, 9],
        [18, 11],
        [13, 6],
      ],
      c.scarlet[3],
    );
    a.line(
      [
        [16, 4],
        [19, 4],
      ],
      c.scarlet[4],
    );
    a.shape(
      [
        [11, 5],
        [14, 5],
        [19, 10],
        [19, 13],
        [17, 13],
        [11, 7],
      ],
      c.brass[3],
    );
    a.shape(
      [
        [11, 8],
        [16, 13],
        [9, 20],
        [5, 20],
        [4, 19],
        [4, 15],
      ],
      c.linen[3],
    );
    a.line(
      [
        [6, 16],
        [12, 10],
      ],
      c.linen[4],
    );
    a.shape(
      [
        [5, 17],
        [8, 17],
        [8, 19],
        [5, 19],
      ],
      c.cobalt[3],
    );
    a.pixel(4, 21, c.cobalt[4]);
  },
  tileInspector: (a) => {
    // Stacked isometric tile layers (terrain bottom, mid layer, highlighted top layer) + brass badge.
    a.shape(
      [
        [12, 13],
        [21, 17],
        [12, 21],
        [3, 17],
      ],
      c.green[3],
    );
    a.line(
      [
        [4, 17],
        [12, 20],
        [20, 17],
      ],
      c.green[1],
    );
    a.shape(
      [
        [12, 8],
        [21, 12],
        [12, 16],
        [3, 12],
      ],
      c.cobalt[3],
    );
    a.line(
      [
        [4, 12],
        [12, 15],
        [20, 12],
      ],
      c.cobalt[1],
    );
    a.shape(
      [
        [12, 3],
        [21, 7],
        [12, 11],
        [3, 7],
      ],
      c.brass[3],
    );
    a.line(
      [
        [5, 7],
        [12, 4],
        [19, 7],
      ],
      c.brass[4],
    );
    a.rect(11, 6, 2, 2, c.linen[4]);
  },
  cheats: (a) => {
    // Classic Golden Shovel: diagonal wooden/gold handle, curved golden blade, sparkle glints.
    // D-grip handle at top-right
    a.shape(
      [
        [15, 2],
        [20, 2],
        [21, 7],
        [17, 8],
        [14, 5],
      ],
      c.brass[2],
    );
    a.pixel(17, 4, TRANSPARENT);
    a.pixel(18, 4, TRANSPARENT);
    a.pixel(18, 5, TRANSPARENT);
    a.line(
      [
        [16, 3],
        [19, 3],
        [20, 6],
      ],
      c.brass[4],
    );
    // Shaft from grip down-left into blade collar
    a.stroke(
      [
        [16, 7],
        [10, 13],
      ],
      c.brass,
    );
    a.line(
      [
        [15, 7],
        [10, 12],
      ],
      c.brass[4],
    );
    // Golden shovel blade at bottom-left
    a.shape(
      [
        [8, 11],
        [12, 15],
        [7, 21],
        [3, 21],
        [3, 17],
      ],
      c.brass[3],
    );
    a.line(
      [
        [4, 17],
        [8, 13],
      ],
      c.brass[4],
    );
    a.line(
      [
        [5, 20],
        [10, 15],
      ],
      c.brass[1],
    );
    a.pixel(6, 16, c.brass[4]);
    a.pixel(5, 18, c.brass[4]);
    // Sparkle star top-left
    a.pixel(6, 5, c.brass[4]);
    a.pixel(5, 6, c.brass[3]);
    a.pixel(7, 6, c.brass[3]);
    a.pixel(6, 7, c.brass[4]);
    a.pixel(6, 6, c.brass[4]);
    // Second small glint bottom-right
    a.pixel(18, 17, c.brass[4]);
    a.pixel(17, 18, c.brass[3]);
    a.pixel(19, 18, c.brass[3]);
    a.pixel(18, 19, c.brass[4]);
  },
  keeperTalk: (a) => {
    // Sculpted lectern podium with microphone and brass acoustic waves.
    a.plate(4, 19, 12, 3, c.stone);
    a.plate(6, 11, 8, 8, c.green);
    a.plate(4, 8, 12, 3, c.timber);
    a.rect(8, 13, 4, 4, c.brass[3]);
    a.stroke(
      [
        [12, 8],
        [13, 5],
      ],
      c.steel,
    );
    a.oval(14, 5, 3, 2, c.brass);
    // Soundwave arcs radiating from the podium mic.
    a.line(
      [
        [17, 4],
        [19, 6],
        [17, 8],
      ],
      c.brass[3],
    );
    a.line(
      [
        [19, 2],
        [22, 6],
        [19, 10],
      ],
      c.brass[4],
    );
  },
  next: (a) => arrow(a, false),
  prev: (a) => arrow(a, false),
  raise: (a) => arrow(a, true),
  lower: (a) => arrow(a, true),
  plus: (a) => cross(a, true),
  minus: (a) => cross(a, false),
  sun,
  cloud: (a) => cloud(a, 'cloud'),
  rain: (a) => cloud(a, 'rain'),
  storm: (a) => cloud(a, 'storm'),
  menu: (a) => {
    for (const y of [4, 10, 16]) a.plate(4, y, 16, 3, c.timber);
  },
  exit: (a) => {
    a.plate(4, 4, 12, 16, c.steel);
    a.shape(
      [
        [6, 4],
        [13, 6],
        [13, 18],
        [6, 21],
      ],
      c.timber[3],
    );
    a.line(
      [
        [7, 6],
        [11, 7],
        [11, 17],
      ],
      c.timber[4],
    );
    a.pixel(10, 12, c.bark[1]);
    a.shape(
      [
        [14, 10],
        [17, 10],
        [17, 7],
        [22, 12],
        [17, 17],
        [17, 14],
        [14, 14],
      ],
      c.green[3],
    );
  },
} satisfies Partial<Record<IconName, Drawing>>;
