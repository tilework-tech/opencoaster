import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { PieceFlag } from '../sim/track/track-types';
import type { PieceMode } from '../sim/track/track-types';
import { snapshotPiece } from '../ui/track-selection';
import type { SnapshotPiece } from '../ui/track-selection';
import { RIDE_INFO_STRIDE, RideFlag, RideInfo, TRACK_LINK_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { parseDesign, serializeDesign } from './format';
import type { TrackDesign } from './format';

const isStation = (piece: SnapshotPiece) =>
  (PIECES_BY_ID[piece.pieceType]!.flags & PieceFlag.Station) !== 0;

/**
 * Reads a built coaster from a snapshot as a design that starts at the front of a station run.
 * Throws when the ride is missing or its track is not one complete circuit.
 */
export function exportDesign(snapshot: Snapshot, rideId: number, name: string): TrackDesign {
  let info = -1;
  for (let row = 0; row < snapshot.rides.count; row++)
    if (snapshot.rideInfo[row * RIDE_INFO_STRIDE + RideInfo.Id] === rideId)
      info = row * RIDE_INFO_STRIDE;
  const ride =
    info < 0 ? undefined : RIDE_CATALOG[snapshot.rideInfo[info + RideInfo.Type] as RideType];
  if (!ride?.usesTrack) throw new Error('Only a coaster or other tracked ride can be saved.');
  const flags = snapshot.rideInfo[info + RideInfo.Flags];
  const closed = (flags & RideFlag.CircuitClosed) !== 0;
  const count = snapshot.rideInfo[info + RideInfo.TrackPieces];
  const pieces: SnapshotPiece[] = [];
  for (let row = 0; row < snapshot.tracks.count; row++) {
    const piece = snapshotPiece(snapshot, snapshot.trackLinks[row * TRACK_LINK_STRIDE]!);
    if (piece?.rideId === rideId) pieces.push(piece);
  }
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const start = pieces.find(
    (p) => isStation(p) && !(byId.has(p.prev) && isStation(byId.get(p.prev)!)),
  );
  if (!closed || !start || pieces.length !== count)
    throw new Error('Only a complete circuit with a station can be saved as a design.');
  const ordered: SnapshotPiece[] = [];
  let piece: SnapshotPiece | undefined = start;
  do {
    ordered.push(piece);
    piece = byId.get(piece.next);
  } while (piece && piece !== start && ordered.length <= count);
  if (ordered.length !== count)
    throw new Error('Only a complete circuit with a station can be saved as a design.');
  return parseDesign(
    JSON.parse(
      serializeDesign({
        name,
        rideType: ride.id as RideType,
        ratings:
          flags & RideFlag.Tested
            ? {
                excitement: snapshot.rideInfo[info + RideInfo.Excitement],
                intensity: snapshot.rideInfo[info + RideInfo.Intensity],
                nausea: snapshot.rideInfo[info + RideInfo.Nausea],
              }
            : undefined,
        pieces: ordered.map((p) => ({
          piece: PIECES_BY_ID[p.pieceType]!.name,
          mode: p.mode as PieceMode,
        })),
      }),
    ),
  );
}
