/**
 * A point in a staging set, in metres: x to the right of the master view,
 * y up, z toward the master camera (so -z is "north").
 */
export type StagePoint3 = [number, number, number];

/** A point on the floor, in metres: x and z. */
export type StageFloorPoint = [number, number];

export type SetBlockShape = 'box' | 'cylinder' | 'sphere' | 'wedge';

/** One rough solid of a set, prop stand-in or dressing piece. */
export interface SetBlock {
  shape: SetBlockShape;
  /** Center of the block. */
  position: StagePoint3;
  /** Width (x), height (y) and depth (z). A cylinder uses width as its diameter. */
  size: StagePoint3;
  /** Turn around the vertical axis in degrees, counterclockwise seen from above. */
  yaw?: number;
  /** Six-digit hex color, for example `#67503A`. */
  color: string;
}
