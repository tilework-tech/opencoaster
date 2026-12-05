import { box, cylinder, rotateMesh, translateMesh } from '../../mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, oval } from './common';

function mapBoard(frame: number) {
  const board = [
    ...box([-0.179, 0.339, 0.067], [0.179, 0.368, 0.277], m.yellow),
    ...box([-0.15, 0.368, 0.09], [0.15, 0.376, 0.255], m.white),
    ...box([-0.13, 0.376, 0.112], [-0.002, 0.382, 0.174], m.green),
    ...box([0.035, 0.376, 0.156], [0.127, 0.382, 0.235], m.blue),
    ...box([-0.108, 0.382, 0.185], [0.102, 0.388, 0.207], m.orange),
    ...box([-0.019, 0.387, 0.179], [0.035, 0.396, 0.229], frame % 2 === 0 ? m.lamp : m.red),
  ];
  return [...translateMesh(board, 0, 0, 0.11), ...rotateMesh(board, 1), ...rotateMesh(board, 3)];
}

export const informationKiosk: FacilityModel = {
  key: 'facilities/information-kiosk',
  frames: 4,
  build(frame) {
    return [
      ...counterBooth(m.wood, m.blue, frame),
      ...cylinder(0, 0, 0.44, 0.5, 0.425, 0.417, 16, m.yellow),
      ...cylinder(0, 0, 0.5, 0.616, 0.402, 0.35, 16, m.blue),
      ...cylinder(0, 0, 0.616, 0.717, 0.35, 0.231, 16, m.glass),
      ...cylinder(0, 0, 0.717, 0.786, 0.231, 0.09, 16, m.blue),
      ...cylinder(0, 0, 0.785, 0.848, 0.068, 0.053, 10, m.yellow),
      ...oval([0, 0, 0.877], 0.061, 0.055, m.lamp),
      ...mapBoard(frame),
    ];
  },
};
