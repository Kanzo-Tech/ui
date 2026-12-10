import type { Engine } from "@kanzo-tech/mosaic/engine";
import { Dictionary } from "./categories";
import type { Binding } from "./channels";
import type { Graph } from "@kanzo-tech/graphar";
import { placed, propertyOf, readColumns, readLinks, sizeOf } from "./source";

/**
 * **The whole graph, read once and laid out as cosmos.gl's buffers.** A vertex's `dense_id` is its
 * index, and a vertex type is one contiguous range of them, so each type's answer is written into
 * its own slice and nothing is resolved row by row.
 */

/** Where the vertices start and how they connect — read once per graph and per position binding. */
export interface Geometry {
  readonly structure: Graph;
  /** Every vertex: ids `0 … size − 1`. */
  readonly size: number;
  /**
   * `[x, y, …]` by id. With `x` and `y` bound, the columns' values — `NaN` where a table lacks them,
   * which cosmos.gl does not draw. Unbound, a seeded start for the layout, inside `space`.
   */
  readonly positions: Float32Array;
  /** Whether the positions are the data's (`x`/`y` bound) or a start for the layout to move. */
  readonly bound: boolean;
  /** `[src, dst, …]` by id, every relation. */
  readonly links: Float32Array;
  /** Bound positions' extent; `null` for a layout's start, whose square is `space`. */
  readonly extent: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null;
  /** The side of the square the layout runs in. */
  readonly space: number;
}

/** What the bound channels say about each vertex — read again when a binding changes. */
export interface Encoding {
  /** By id, the category's rank. */
  readonly ranks: Uint32Array;
  /** By id, the size ramp's raw value: the bound `r` column, or the vertex's degree. */
  readonly sizes: Float32Array;
  /** By id, the cluster a layout pulls the vertex toward, or `null` when `cluster` is unbound. */
  readonly clusters: (number | undefined)[] | null;
  /** What each rank is: the seed, then the other values seen, in rank order. */
  readonly domain: readonly unknown[];
}

/**
 * The layout's square: cosmos.gl's own 4,096 up to 200,000 vertices, and twice that past them —
 * measured on the gate in `/docs/graph/layout`: at 500,000 the default square presses the layout
 * against its border and the communities mix.
 */
export const spaceFor = (size: number): number => (size > 200_000 ? 8192 : 4096);

/** A seeded `[0, 1)`: the same start for the same graph, so a layout is reproducible. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * **Cosmograph's start**: a Gaussian around the square's centre, its spread growing with the graph up
 * to an eighth of the side — tight enough that the forces gather it in a few hundred ticks, wide
 * enough that a million points are not one pixel.
 */
function seeded(size: number, space: number): Float32Array {
  const next = random(size);
  const sigma = (space / 8) * Math.sqrt(Math.min(1, size / 1.5e6));
  const positions = new Float32Array(2 * size);
  for (let i = 0; i < size; i++) {
    const r = Math.sqrt(-2 * Math.log(1 - next())) * sigma;
    const theta = 2 * Math.PI * next();
    positions[2 * i] = space / 2 + r * Math.cos(theta);
    positions[2 * i + 1] = space / 2 + r * Math.sin(theta);
  }
  return positions;
}

function extentOf(positions: Float32Array): Geometry["extent"] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 2) {
    const x = positions[i] as number;
    const y = positions[i + 1] as number;
    if (Number.isNaN(x) || Number.isNaN(y)) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x0 > x1 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Whether any vertex type has the property — the graph's own judgement of a binding.
 *
 * A column is chosen on one graph and stored per person, so it reaches graphs that lack it. Such a
 * binding is UNBOUND rather than a column of nulls: positions of `NaN` everywhere, or a cluster
 * force with no clusters, would be a picture of nothing. It is `resolvePref`'s rule — a value the
 * options no longer hold falls back — applied where the options are known.
 */
export function carries(structure: Graph, column: string | undefined): column is string {
  return column !== undefined && structure.vertexTypes.some((type) => propertyOf(type, column) !== undefined);
}

/**
 * The links, and the positions: two bound columns, or a seeded start for the layout. The links `read`
 * already for this graph are kept, so a move of `x` or `y` reads the positions and nothing else.
 */
export async function loadGeometry(engine: Engine, structure: Graph, binding: Binding, signal?: AbortSignal, read?: Float32Array): Promise<Geometry> {
  const size = sizeOf(structure);
  const space = spaceFor(size);
  const bound = carries(structure, binding.x) && carries(structure, binding.y);
  const [links, columns] = await Promise.all([
    read ?? readLinks(engine, structure, signal),
    bound ? readColumns(engine, structure, [binding.x as string, binding.y as string], signal) : Promise.resolve([]),
  ]);
  if (!bound) return { structure, size, positions: seeded(size, space), bound, links, extent: null, space };
  const positions = new Float32Array(2 * size).fill(Number.NaN);
  for (const { table, answer } of columns) {
    // Raw, not `numbers`: a null is an unplaced vertex, which a coercion would put at 0.
    const xs = answer.getChild(binding.x as string)?.toArray() ?? [];
    const ys = answer.getChild(binding.y as string)?.toArray() ?? [];
    for (let i = 0; i < answer.numRows; i++) {
      const at = 2 * (table.first + i);
      // Half a position is none: a vertex with only one of the two values is unplaced on both axes,
      // so "placed" is one test on either coordinate wherever it is read.
      const whole = xs[i] !== null && ys[i] !== null;
      positions[at] = whole ? Number(xs[i]) : Number.NaN;
      positions[at + 1] = whole ? Number(ys[i]) : Number.NaN;
    }
  }
  return { structure, size, positions, bound, links, extent: extentOf(positions), space };
}

/** Each vertex's degree over every relation — the size a point takes when `r` is unbound. */
function degrees(size: number, links: Float32Array): Float32Array {
  const degree = new Float32Array(size);
  for (let i = 0; i < links.length; i++) {
    const id = links[i] as number;
    degree[id] = (degree[id] as number) + 1;
  }
  return degree;
}

/** The bound channels — category, size and cluster — over every vertex. */
export async function loadEncoding(
  engine: Engine,
  geometry: Geometry,
  binding: Binding,
  seed: readonly unknown[],
  signal?: AbortSignal,
): Promise<Encoding> {
  const { structure, size } = geometry;
  // A cluster column the graph lacks is unbound, as a position column is — see `carries`.
  const clusterBy = carries(structure, binding.cluster) ? binding.cluster : undefined;
  const select = [binding.category, binding.size, clusterBy].filter((c): c is string => c !== undefined);
  const answers = select.length > 0 ? await readColumns(engine, structure, [...new Set(select)], signal) : [];
  const dictionary = new Dictionary(seed);
  const codes = new Uint32Array(size);
  const sizes = binding.size === undefined ? degrees(size, geometry.links) : new Float32Array(size).fill(Number.NaN);
  const groups = clusterBy === undefined ? null : new Dictionary();
  const clusters: (number | undefined)[] | null = groups ? new Array<number | undefined>(size) : null;
  if (binding.byTable) {
    for (const { type, first } of placed(structure)) codes.fill(dictionary.code(type.type), first, first + type.count);
  } else if (binding.category === undefined) {
    codes.fill(dictionary.code(null));
  }
  for (const { table, answer } of answers) {
    // Raw, not `numbers`: a category or a cluster is any value, and a null is a value of its own.
    const values = binding.category === undefined || binding.byTable ? undefined : answer.getChild(binding.category)?.toArray();
    const ramp = binding.size === undefined ? undefined : answer.getChild(binding.size)?.toArray();
    const cluster = clusterBy === undefined ? undefined : answer.getChild(clusterBy)?.toArray();
    for (let i = 0; i < answer.numRows; i++) {
      const id = table.first + i;
      if (values) codes[id] = dictionary.code(values[i] ?? null);
      if (ramp) sizes[id] = ramp[i] === null ? Number.NaN : Number(ramp[i]);
      if (cluster && clusters && groups) clusters[id] = cluster[i] === null ? undefined : groups.code(cluster[i]);
    }
  }
  const order = dictionary.ranks();
  const ranks = codes.map((code) => order[code] ?? 0);
  const domain: unknown[] = [];
  order.forEach((rank, code) => {
    domain[rank] = dictionary.values[code];
  });
  return { ranks, sizes, clusters, domain };
}
