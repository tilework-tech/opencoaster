/** Piece ID uses bits 0–7 and 13–14. Direction uses bits 8–9 and 15. */
export function packTrackMetadata(
  pieceType: number,
  dir: number,
  mode: number,
  rideId: number,
): number {
  return (
    (rideId << 16) |
    (mode << 10) |
    ((dir & 3) << 8) |
    ((dir & 4) << 13) |
    ((pieceType & 0x300) << 5) |
    (pieceType & 0xff)
  );
}

export function trackPieceType(word: number): number {
  return (word & 0xff) | ((word >>> 5) & 0x300);
}

export function trackDirection(word: number): number {
  return ((word >>> 8) & 3) | ((word >>> 13) & 4);
}
