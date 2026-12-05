/** How a ride's cars are attached to its track, which decides their extra motion. */
export const enum VehicleKind {
  /** Seated cars above the rail. */
  Standard = 0,
  /** Cars hang rigidly below the rail. */
  Inverted = 1,
  /** Cars hang below the rail on a pivot and swing out on turns. */
  Swinging = 2,
  /** Cars turn freely on their bogie and spin from the forces of the turns. */
  Spinning = 3,
  /** Riders lie along the car: on their backs on upright track, face down when it is upside down. */
  Flying = 4,
  Bobsled = 5,
  Tub = 6,
  Dinghy = 7,
  Raft = 8,
  /** Free-racing go-karts with dual-lane lateral offsets and per-kart speed variation. */
  GoKart = 9,
}
