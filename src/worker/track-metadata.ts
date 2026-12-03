/** Piece ID uses bits 0–7 and 13–15, leaving direction, drive mode and ride ID in place. */
export function packTrackMetadata(
  pieceType: number,
  dir: number,
  mode: number,
  rideId: number,
): number {
  return (
    (rideId << 16) | (mode << 10) | (dir << 8) | ((pieceType & 0x700) << 5) | (pieceType & 0xff)
  );
}

export function trackPieceType(word: number): number {
  return (word & 0xff) | ((word >>> 5) & 0x700);
}
