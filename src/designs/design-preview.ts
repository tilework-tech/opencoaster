import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { samplePoint } from '../sim/track/clearance';
import { PieceFlag } from '../sim/track/track-types';
import { calculateTrackedRideRatings } from '../sim/vehicles/vehicle-ratings';
import type { TrackDesign } from './format';
import { planDesign } from './planner';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Track geometry and site bounds come from the same plan used to build the design. */
export function designPreview(design: TrackDesign) {
  const { commands, tiles } = planDesign(design, 0, { x: 0, y: 0, level: 0, dir: 0 });
  const points: [number, number][] = [];
  const site = [...tiles];
  let rideLength = 0;
  let inversionCount = 0;
  let dropCount = 0;
  let highestDrop = 0;
  let descent = 0;
  let previous = 0;
  for (const command of commands) {
    if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      site.push([command.x, command.y]);
    } else if (command.type === 'placeTrack') {
      const piece = PIECES_BY_ID[command.pieceType]!;
      rideLength += piece.length;
      if (piece.flags & PieceFlag.Inverted) inversionCount++;
      const last = piece.sampleCount - 1;
      const stride = Math.max(1, Math.ceil(last / 16));
      for (let i = 0; i <= last; i++) {
        const [x, y, height] = samplePoint(
          piece.sampleStart + i,
          command.x,
          command.y,
          command.z,
          command.dir,
        );
        if (i % stride === 0 || i === last) points.push([x - y, (x + y) / 2 - height]);
        if (height < previous) descent += previous - height;
        if (height > previous && descent > 0) {
          dropCount++;
          descent = 0;
        }
        highestDrop = Math.max(highestDrop, descent);
        previous = height;
      }
    }
  }
  if (descent > 0) dropCount++;
  const [left, top, right, bottom] = bounds(site);
  const footprint = `${right - left + 1} × ${bottom - top + 1} tiles`;

  // Approximate peak speed from the largest descent with the ride physics' gravity and a chain
  // lift starting speed. Forces, train configuration and scenery require an actual test run.
  const liftSpeedQ8 = 1280;
  const gravityQ8 = 32;
  const maxSpeed = Math.round(Math.sqrt(liftSpeedQ8 ** 2 + 2 * gravityQ8 * 256 * highestDrop));
  const ratings = calculateTrackedRideRatings(
    {
      maxSpeed,
      averageSpeed: Math.round((liftSpeedQ8 + maxSpeed) / 2),
      dropCount,
      highestDrop,
      inversionCount,
      maxVerticalGQ8: 256,
      minVerticalGQ8: 0,
      maxLateralGQ8: 0,
      rideLength,
      airtimeTicks: 0,
    },
    RIDE_CATALOG[design.rideType].ratingProfile,
  );
  return { footprint, ratings, thumbnail: trackThumbnail(points) };
}

function bounds(points: readonly [number, number][]): [number, number, number, number] {
  let [left, top] = points[0]!;
  let right = left;
  let bottom = top;
  for (const [x, y] of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right, bottom];
}

function trackThumbnail(points: readonly [number, number][]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'design-thumbnail');
  svg.setAttribute('viewBox', '0 0 96 72');
  svg.setAttribute('aria-hidden', 'true');
  const [left, top, right, bottom] = bounds(points);
  const width = right - left;
  const height = bottom - top;
  const scale = Math.min(76 / Math.max(width, 1), 52 / Math.max(height, 1));
  const coords = points.map(([x, y]) => [
    (48 + (x - left - width / 2) * scale).toFixed(2),
    (36 + (y - top - height / 2) * scale).toFixed(2),
  ]);
  const rail = document.createElementNS(SVG_NS, 'polyline');
  rail.setAttribute('points', coords.map((point) => point.join(',')).join(' '));
  const station = document.createElementNS(SVG_NS, 'circle');
  station.setAttribute('cx', coords[0]![0]!);
  station.setAttribute('cy', coords[0]![1]!);
  station.setAttribute('r', '3');
  svg.append(rail, station);
  return svg;
}
