"use client";

import { cn, SectionProvider, useKanzoTheme, type PrefSpecimen } from "@kanzo-tech/ui";
import { type ReactNode, useId, useMemo } from "react";
import type { Channels } from "../core/channels";
import { type Graph, isNumeric, isTemporal } from "@kanzo-tech/graphar";
import type { LabelLevel, Look } from "../core/types";
import { lookFrom } from "../render/graph-looks";
import { scaleOf } from "../render/graph-model";
import { useGraphState } from "../react/use-graph-state";
import { ShapeGlyph } from "./shape-glyph";

type PrefOption = Parameters<PrefSpecimen>[0];

/**
 * **What only the graph knows about its section** — the columns of the graph it attached, and a
 * picture for each option a person picks by looking.
 *
 * `GRAPH_SECTION` says what may be set; a manifest is data, so it cannot know a graph or draw a
 * mark. The root can, and it says so the way every section's owner does: a `SectionProvider` over
 * its subtree, which is how a `<Pref>` anywhere beneath — or `PreferencesSections namespace="graph"`
 * — draws the whole control with no host passing a list it does not own. The theme provider does the
 * same for the core's themes.
 */
export function GraphSection({ children }: { children?: ReactNode }) {
  const structure = useGraphState((s) => s.structure);
  const sources = useMemo(() => fieldsOf(structure), [structure]);
  return (
    <SectionProvider namespace="graph" sources={sources} specimens={SPECIMENS}>
      {children}
    </SectionProvider>
  );
}

/** Every vertex type's properties, once each by name, sorted: all of them, the numeric and the temporal ones. */
function fieldsOf(structure: Graph | null): Record<"columns" | "numeric-columns" | "temporal-columns", PrefOption[]> {
  const any = new Set<string>();
  const numeric = new Set<string>();
  const times = new Set<string>();
  for (const type of structure?.vertexTypes ?? []) {
    for (const property of type.properties) {
      const { name } = property;
      // The key is the type's, and a list is a value, not an axis or a group.
      if (property.primary || property.list) continue;
      any.add(name);
      if (isNumeric(property)) numeric.add(name);
      if (isTemporal(property)) times.add(name);
    }
  }
  const options = (names: Set<string>) => [...names].sort().map((name) => ({ value: name, label: name }));
  return { columns: options(any), "numeric-columns": options(numeric), "temporal-columns": options(times) };
}

/**
 * What the previews draw with: the categorical scale over the preview's ranks, and one ink for the
 * links. Neutral on purpose — the channels a canvas binds are its host's, and a preview that guessed
 * them would promise a picture the canvas might not paint.
 */
const PREVIEW: Channels = { stroke: "var(--muted-foreground)" };

/**
 * The small graph with ONE axis changed — the current picture, every other axis as the reader set
 * it, so a card shows what picking it would do rather than a picture nobody is looking at.
 */
function AxisPreview({ axis, value }: { axis: string; value: string }) {
  // A specimen is drawn by a `<Pref>`, which is only ever under the theme provider.
  const prefs = useKanzoTheme().sectionPrefs.graph ?? {};
  const values = Object.fromEntries(Object.entries(prefs).map(([key, pref]) => [key, pref.value]));
  return <LookPreview channels={PREVIEW} look={lookFrom({ ...values, [axis]: value })} />;
}

const SPECIMENS: Readonly<Record<string, PrefSpecimen>> = {
  marks: (option) => <AxisPreview axis="marks" value={option.value} />,
  labels: (option) => <AxisPreview axis="labels" value={option.value} />,
  edges: (option) => <AxisPreview axis="edges" value={option.value} />,
  placement: (option) => <ModePreview mode={option.value as Mode} />,
};

/**
 * One small graph — the same seven vertices and eight edges on every card, so every pixel that differs
 * comes from the look. Glyphs are `ShapeGlyph` and colours `scaleOf`, the canvas's own, so a card
 * cannot promise a picture the canvas does not paint.
 */
const NODES = [
  { x: 18, y: 36, rank: 0, ramp: 1 },
  { x: 40, y: 16, rank: 1, ramp: 0.3 },
  { x: 44, y: 52, rank: 1, ramp: 0.3 },
  { x: 70, y: 32, rank: 2, ramp: 0.7 },
  { x: 94, y: 14, rank: 3, ramp: 0.45 },
  { x: 96, y: 50, rank: 2, ramp: 0.2 },
  { x: 120, y: 32, rank: 0, ramp: 0.85 },
] as const;

const EDGES = [
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 3],
  [3, 4],
  [3, 5],
  [4, 6],
  [5, 6],
] as const;

/**
 * Which of the preview's vertices carry a title at each label level, biggest first — the canvas's
 * rule drawn small: Hovered is the one under the pointer, Top the biggest, Visible more of them, All
 * every one. A title is a bar, not a word, so the card reads the same in every language.
 */
const TITLED: Readonly<Record<LabelLevel, readonly number[]>> = {
  none: [],
  hovered: [3],
  top: [0, 6],
  visible: [0, 6, 3, 4],
  all: [0, 6, 3, 4, 1, 2, 5],
};

/**
 * Screen pixels to the card's units, one factor for every look: Ink's larger floor is the look. The
 * card is drawn as tall as Placement's pictures are wide, so a mark, a title and a curve each read at
 * a glance on a fifth of the panel: a strip of the canvas, shrunk to fit a card, was too small to
 * tell one option from the next. *What would reverse it:* a card row too wide for the panel.
 */
const SCALE = 0.8;

function LookPreview({ channels, className, look }: { channels: Channels; className?: string; look: Look }) {
  const id = useId();
  const scale = scaleOf(channels);
  const radius = (ramp: number) => (look.size[0] + ramp * (look.size[1] - look.size[0])) * SCALE;
  return (
    <svg
      aria-hidden
      className={cn("h-14 w-full", className)}
      preserveAspectRatio="xMidYMid meet"
      viewBox="0 0 138 68"
    >
      {(look.link.render ? EDGES : []).map(([from, to]) => {
        const a = NODES[from];
        const b = NODES[to];
        // cosmos.gl bows a link by a fraction of its length: the midpoint pushed along the perpendicular.
        const cx = (a.x + b.x) / 2 - (b.y - a.y) * look.link.curve;
        const cy = (a.y + b.y) / 2 + (b.x - a.x) * look.link.curve;
        return (
          <path
            d={`M${a.x} ${a.y}Q${cx} ${cy} ${b.x} ${b.y}`}
            fill="none"
            key={`${from}-${to}`}
            stroke={channels.stroke ?? scale.color(a.rank)}
            // A link the canvas draws faint, among thousands, is drawn so a card's seven read as links.
            strokeOpacity={Math.max(look.link.opacity, 0.6)}
            strokeWidth={look.link.width * 1.5}
          />
        );
      })}
      {TITLED[look.labels].map((i) => {
        const node = NODES[i];
        if (!node) return null;
        const r = radius(node.ramp);
        return <rect fill="currentColor" fillOpacity={0.7} height={5} key={`title-${i}`} rx={1.5} width={24} x={node.x - 12} y={node.y - r - 8} />;
      })}
      {look.labels === "hovered" ? (
        <circle cx={NODES[3].x} cy={NODES[3].y} fill="none" r={radius(NODES[3].ramp) + 3.5} stroke="var(--primary)" strokeWidth={1.5} />
      ) : null}
      {NODES.map((node, i) => {
        const r = radius(node.ramp);
        return (
          <ShapeGlyph
            color={scale.color(node.rank)}
            height={r * 2}
            key={i}
            shape={scale.shape(node.rank)}
            width={r * 2}
            x={node.x - r}
            y={node.y - r}
          />
        );
      })}
      {look.vignette ? (
        <>
          <defs>
            <radialGradient id={id}>
              <stop offset="55%" stopColor="var(--background)" stopOpacity="0" />
              <stop offset="100%" stopColor="var(--background)" stopOpacity="0.85" />
            </radialGradient>
          </defs>
          <rect fill={`url(#${id})`} height="68" width="138" />
        </>
      ) : null}
    </svg>
  );
}

type Mode = "force" | "map" | "clustered";

/**
 * What each mode does to a handful of points, drawn small — the same register as the look's previews.
 * Points in `currentColor`, so the card's own text colour is the ink and a checked card needs nothing.
 */
const DOTS: Record<Mode, readonly (readonly [number, number])[]> = {
  force: [[10, 12], [22, 6], [24, 18], [36, 11], [48, 5], [50, 19]],
  map: [[12, 18], [20, 10], [28, 14], [36, 6], [44, 16], [52, 9]],
  clustered: [[10, 8], [15, 15], [19, 9], [44, 9], [49, 16], [53, 8]],
};
const LINKS: readonly (readonly [number, number])[] = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5]];

function ModePreview({ mode }: { mode: Mode }) {
  const dots = DOTS[mode] ?? DOTS.force;
  let under: ReactNode = null;
  if (mode === "force") {
    under = LINKS.map(([a, b]) => (
      <line key={`${a}-${b}`} strokeOpacity={0.4} x1={dots[a]?.[0]} x2={dots[b]?.[0]} y1={dots[a]?.[1]} y2={dots[b]?.[1]} />
    ));
  } else if (mode === "map") {
    under = <path d="M4 22H60M4 22V2" strokeOpacity={0.4} />;
  } else {
    under = [
      <circle cx={15} cy={11} fill="none" key="a" r={9} strokeDasharray="2 2" strokeOpacity={0.4} />,
      <circle cx={49} cy={11} fill="none" key="b" r={9} strokeDasharray="2 2" strokeOpacity={0.4} />,
    ];
  }
  return (
    <svg aria-hidden className="h-14 w-full" preserveAspectRatio="xMidYMid meet" stroke="currentColor" viewBox="0 0 64 24">
      {under}
      {dots.map(([x, y]) => (
        <circle cx={x} cy={y} fill="currentColor" key={`${x}-${y}`} r={2} stroke="none" />
      ))}
    </svg>
  );
}
