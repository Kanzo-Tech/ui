import type { Graph as Cosmos } from "@cosmos.gl/graph";
import type { Geometry } from "../core/load";

type Extent = NonNullable<Geometry["extent"]>;

/**
 * **Where the graph's extent sits in cosmos.gl's square** — centred, and scaled down only past the
 * box the device can simulate in. Drawing alone is translation-invariant, but the layout is not:
 * gravity pulls toward the square's centre and many-body bins points on a grid over `[0, side]²`,
 * so an extent left where it was contracts toward a corner and falls off the grid.
 *
 * **`kx` and `ky` are never negative, and that is what keeps north up.** cosmos.gl's space is y-up —
 * its store maps `scalePointY.domain([side, 0])` onto the screen top-down — so a latitude bound to
 * `y` draws north at the top as long as nothing here flips it. A screen-convention flip would put it
 * south.
 *
 * **One unit of `x` is `aspectRatio` units of `y` long** — Observable Plot's `aspectRatio`, and the
 * name `ChartRoot` already passes to it. The graph's default is 1, where Plot's is none: a degree of
 * longitude and one of latitude drawn the same length is what a map is, and `x`/`y` were bound for
 * maps first. `null` frees the two scales, as Plot's absent `aspectRatio` does: the extent is drawn
 * at the canvas's own proportions (`canvas`, its width over its height), so two columns in unrelated
 * units — a year across, a ratio up — fill the canvas instead of a strip of it.
 *
 * What would reverse the default: a graph whose bound columns are more often not a map than a map.
 * What `null` cannot do: follow a resize. The positions are placed once, at the canvas's proportions
 * then, because cosmos.gl holds them on the GPU and a layout may have moved them since; a canvas that
 * changes shape is framed again at the old proportions, with a margin on the sides that grew.
 */
export interface Placement {
  readonly side: number;
  readonly kx: number;
  readonly ky: number;
  readonly dx: number;
  readonly dy: number;
}

export function placementOf(extent: Extent, box: number, aspectRatio: number | null = 1, canvas = 1): Placement {
  // Free scales are a ratio chosen so the extent comes out at the canvas's proportions.
  const ratio = aspectRatio ?? (extent.w > 0 && extent.h > 0 && canvas > 0 ? (canvas * extent.h) / extent.w : 1);
  const longest = Math.max(extent.w * ratio, extent.h, 2);
  const k = longest > box ? box / longest : 1;
  const side = longest * k;
  const [kx, ky] = [k * ratio, k];
  return { side, kx, ky, dx: (side - extent.w * kx) / 2 - extent.x * kx, dy: (side - extent.h * ky) / 2 - extent.y * ky };
}

/** Bound positions in the square. A vertex with no value stays `NaN`, which cosmos.gl does not draw. */
export function placed(positions: Float32Array, at: Placement): Float32Array {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 2) {
    out[i] = (positions[i] as number) * at.kx + at.dx;
    out[i + 1] = (positions[i + 1] as number) * at.ky + at.dy;
  }
  return out;
}

/** A point of the data's in the square, by the same placement. */
export function placedAt({ x, y }: { x: number; y: number }, at: Placement): [number, number] {
  return [x * at.kx + at.dx, y * at.ky + at.dy];
}

/** The extent's corners in the square, for a camera that frames it. */
export function cornersOf(extent: Extent, at: Placement): number[] {
  return [...placedAt(extent, at), ...placedAt({ x: extent.x + extent.w, y: extent.y + extent.h }, at)];
}

/**
 * The placement each cosmos.gl graph was last given, kept by the renderer that gave it: a free
 * placement depends on the canvas's proportions at the time, which nothing after can read back, so
 * whoever maps the data to the screen asks for this one rather than working it out again.
 */
const given = new WeakMap<Cosmos, Placement>();
export const remember = (graph: Cosmos, at: Placement | null): void => {
  if (at) given.set(graph, at);
  else given.delete(graph);
};
export const placementGiven = (graph: Cosmos): Placement | undefined => given.get(graph);
