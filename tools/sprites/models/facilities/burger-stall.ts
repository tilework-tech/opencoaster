import { beam, cylinder, quad } from '../../mesh';
import type { Mesh } from '../../mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, stripedCanopy } from './common';

function burger(): Mesh {
  const mesh: Mesh = [
    ...cylinder(0, 0, 0.44, 0.54, 0.26, 0.365, 20, m.orange),
    ...cylinder(0, 0, 0.54, 0.62, 0.365, 0.36, 20, m.wood),
    ...cylinder(0, 0, 0.62, 0.655, 0.371, 0.38, 20, m.red),
    ...cylinder(0, 0, 0.655, 0.72, 0.374, 0.365, 20, m.orange),
    ...cylinder(0, 0, 0.72, 0.81, 0.365, 0.31, 20, m.orange),
    ...cylinder(0, 0, 0.81, 0.88, 0.31, 0.19, 20, m.orange),
    ...cylinder(0, 0, 0.88, 0.902, 0.19, 0.07, 20, m.orange),
  ];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const point = (angle: number, r: number, z: number) =>
      [Math.cos(angle) * r, Math.sin(angle) * r, z] as const;
    mesh.push(
      ...quad(
        [
          point(a, 0.36, 0.605),
          point(a + 0.15, 0.395, 0.582),
          point(a + 0.31, 0.36, 0.617),
          point(a + 0.15, 0.38, 0.643),
        ],
        i % 3 === 0 ? m.yellow : m.green,
      ),
    );
    if (i % 2 === 0) {
      mesh.push(...beam(point(a, 0.21, 0.878), point(a + 0.08, 0.247, 0.859), 0.025, m.white));
    } else {
      mesh.push(...beam(point(a, 0.33, 0.79), point(a + 0.09, 0.313, 0.819), 0.025, m.white));
    }
  }
  return mesh;
}

export const burgerStall: FacilityModel = {
  key: 'facilities/burger-stall',
  frames: 4,
  build: (frame) => [
    ...counterBooth(m.red, m.wood, frame),
    ...stripedCanopy(m.red, m.white),
    ...burger(),
  ],
};
