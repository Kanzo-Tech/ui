import { CELL, TOP_LABELS, VISIBLE_LABELS } from "./render/label-limits";

/**
 * The manifest shape, re-declared structurally rather than imported from `@kanzo-tech/theme`.
 *
 * Third instance of the same call in this repository, and the same reasoning each time: the type is
 * a *shape*, the value is data, and importing it would add a dependency to carry no code. Here it
 * also keeps the arrow pointing one way — a section contributes to the core, and the core does not
 * know it exists, so neither package should have to name the other to make that true.
 *
 * `packages/theme/src/sections.ts` is the definition this conforms to. Two structural declarations
 * can drift; what stops it is that a mismatch is a `tsc` error the moment a host passes this to
 * `validateSection`, which `docs/` does.
 */
type PrefCommon_ = {
  default: string;
  doc: string;
  label?: string;
  when?: { pref: string; eq: string } | { pref: string; neq: string };
};
type SectionPrefDecl_ =
  | (PrefCommon_ & { kind: "choice"; options: readonly { value: string; label: string; hint?: string }[] | { from: string } })
  | (PrefCommon_ & { kind: "toggle" })
  | (PrefCommon_ & { kind: "range"; min: number; max: number; step: number; ends?: readonly [string, string] });

interface SectionManifest {
  namespace: string;
  tokens?: Readonly<Record<string, { default: string; doc: string }>>;
  prefs?: Readonly<Record<string, SectionPrefDecl_>>;
}

/**
 * The graph's contribution to a host's preferences — its tokens and its choices.
 *
 * **It was `LOOK_SECTION`, and the name was half of it.** The look is six of the twelve
 * preferences below; the rest are the six force coefficients, which lived in a `Sim` interface — as
 * the edge layer and the dot grid lived in a `Display` one — with their own defaults and their own
 * hand-rolled sliders. One section, one storage shape, one resolution, one renderer.
 *
 * **The look's axes are Cosmograph's configuration, read as choices.** `edges` is `renderLinks` and
 * `curvedLinks`; `labels` is `showHoveredPointLabel`, `showTopLabels` and `showDynamicLabels` as one
 * scale, because a reader asks *how much text*, not which of three switches. Each is drawn as a
 * segmented set with a sentence for the chosen level, as Cosmograph's own settings say what a
 * control does in words: pictures of each level were tried twice, and at a card's size they read
 * alike. *What would reverse it:* a level a reader could only tell apart by seeing it.
 *
 * Reached by subpath — `@kanzo-tech/graph/section` — and never imported by
 * `@kanzo-tech/theme`. That direction is the whole design: contributing is *using* a namespace, not
 * registering a type in the core, so a consumer who never installs this package pays nothing and
 * `packages/ui` gains no reference to the graph.
 *
 * ## Five colour tokens are gone, and the rule that removed them is the same one
 *
 * A name is worth having when a theme would plausibly give it a value **different from the token it
 * comes out of**. If it can only ever repeat one, it is not a name, it is a use. Applied here:
 *
 * · `vignette` defaulted to `--background`, and the rim fades *toward the page* — any other value
 *   breaks it. It could never differ, so the canvas reads `--background` directly.
 * · `marquee-edge`, `point-ring-focus` and `point-ring-hover` all defaulted to `--primary`, and the
 *   last was declared and never read. A selection outline IS the brand; three names for "the
 *   brand, solid" is the duplication, not the flexibility.
 * · `marquee` was `(brand, alpha 5)` — a *dilution*, which is a derivation and not a name. It is
 *   `color-mix` where it is drawn.
 *
 * What that costs is the capacity for a tenant to redirect them, and measured against the rule
 * nobody wants it: redirecting `vignette` is breaking it. It is the same rule that removed seventeen
 * level-names from the core's vocabulary, applied to a section rather than to the core — which is
 * the half that had not been done.
 *
 * `grid` survives, and it is the only one that is arguable: a dot grid is decorative and drawn at a
 * different weight from a border, so a theme might plausibly want it fainter. The canvas reads it as
 * `--graph-grid` over this default. If no theme ever sets it, it goes too.
 *
 * **A default is a CSS value now, not an object.** It was `{kind, ramp, step}` in three shapes, two
 * of which named a reference tier that no longer exists; `var(--input)` says the same thing with
 * nothing between it and the browser, and the type it mirrored no longer has to be declared
 * structurally in two packages at once.
 */
export const GRAPH_SECTION = {
  namespace: "graph",
  tokens: {
    grid: {
      default: "var(--input)",
      doc: "The dot grid behind the canvas. `--input`, not `--border`: a one-pixel dot in a border's colour is gone on a light page and in any video of it. Decorative, and WCAG 1.4.11 exempts a non-interactive separator by name.",
    },
  },
  prefs: {
    marks: {
      kind: "choice",
      label: "Point size",
      default: "dense",
      doc: "How much ink a point spends. The legible mark is the one to pair the shape channel with — its radius floor is what keeps shape from corrupting the size ramp beside it.",
      options: [
        { value: "fine", label: "Tiny", hint: "Dots, for thousands of points on a map." },
        { value: "dense", label: "Small", hint: "Small points, for a dense graph." },
        { value: "legible", label: "Big", hint: "Big points, easy to tell apart." },
      ],
    },
    labels: {
      kind: "choice",
      label: "Labels",
      default: "top",
      doc: `Which points carry their title, each level adding to the last: the hovered and focused point; the ${TOP_LABELS} biggest; the ${VISIBLE_LABELS} biggest in view; every point in view. In view is cosmos.gl's sample, one point per ${CELL} px square, so no level labels more than the screen holds, whatever the graph's size. A label that would overlap a bigger point's is dropped.`,
      options: [
        { value: "none", label: "None", hint: "No point is named." },
        { value: "hovered", label: "Hover", hint: "The point under the pointer is named." },
        { value: "top", label: "Top", hint: `The ${TOP_LABELS} biggest points are named.` },
        { value: "visible", label: "In view", hint: `The ${VISIBLE_LABELS} biggest points in view are named.` },
        { value: "all", label: "All", hint: "Points in view are named, unless a label would cover a bigger point's." },
      ],
    },
    edges: {
      kind: "choice",
      label: "Edges",
      default: "curved",
      doc: "Whether links are drawn, and how. Curved bows each by a hint, enough to tell two parallel edges apart. Past a few hundred thousand links the layer is fog, and Hidden is the answer.",
      options: [
        { value: "hidden", label: "None", hint: "Points only, no links." },
        { value: "straight", label: "Straight", hint: "Links as straight lines." },
        { value: "curved", label: "Curved", hint: "Links as arcs, so parallel ones part." },
      ],
    },
    // Its own axis rather than a fourth value of `edges`: it is how links composite, not the path
    // they take, and Nebula is additive *and* straight — folded in, one of the two would be lost.
    "additive-links": {
      kind: "toggle",
      label: "Additive links",
      default: "false",
      doc: "Links add where they overlap instead of compositing over one another. Additive light is what makes a dense graph read as flow — and what made 4,280 links at 0.45 swallow 1,543 points on the archive.",
      when: { pref: "edges", neq: "hidden" },
    },
    vignette: {
      kind: "toggle",
      label: "Vignette",
      default: "false",
      doc: "A darkened rim. Mood rather than a reading aid, which is why it is a preference and not a display control.",
    },
    grid: {
      kind: "toggle",
      label: "Dot grid",
      default: "true",
      doc: "The dot grid behind the graph. It pans and subdivides with the camera, which is what makes a pan read as motion rather than as a redraw.",
    },

    /**
     * **Where the points come from, as preferences** — Cosmograph's rule that the data places the
     * points or the layout does, with the cluster force as the third way. The columns are
     * Cosmograph's `pointXBy`, `pointYBy` and `pointClusterBy`, named after them, and their options
     * are the attached graph's own fields: a list only the graph's root knows, so the root answers
     * it (`GraphSection`) and nothing here can.
     *
     * A column outlives the graph it was chosen on — it is stored per person, not per graph — and
     * a graph that lacks it reads it as unbound (`carries`, in the loaders). That is
     * `resolvePref`'s own rule, an illegal value falls back, applied where the options are known.
     */
    placement: {
      kind: "choice",
      label: "Placement",
      default: "force",
      doc: "Where the points come from: the layout, two numeric columns, or the layout pulling points that share a column's value together. Longitude and latitude draw a map, north up.",
      options: [
        { value: "force", label: "Force", hint: "Linked points pull together." },
        { value: "map", label: "Map", hint: "Placed by two numeric columns." },
        { value: "clustered", label: "Clustered", hint: "Points that share a value pull together." },
      ],
    },
    "x-by": {
      kind: "choice",
      label: "X axis",
      default: "",
      doc: "The numeric column the points are placed across by. With only one of the two chosen, the layout runs.",
      options: { from: "numeric-columns" },
      when: { pref: "placement", eq: "map" },
    },
    "y-by": {
      kind: "choice",
      label: "Y axis",
      default: "",
      doc: "The numeric column the points are placed up by — latitude draws north up.",
      options: { from: "numeric-columns" },
      when: { pref: "placement", eq: "map" },
    },
    "cluster-by": {
      kind: "choice",
      label: "Group by",
      default: "",
      doc: "The column whose shared values pull points together while the layout runs.",
      options: { from: "columns" },
      when: { pref: "placement", eq: "clustered" },
    },

    /**
     * **The column a vertex is named by** — Plot's `title`, the root's `title` prop, chosen where
     * the placement's columns are. It is the text of a label, of the hover card, of the inspector's
     * heading, and what a search's free text matches. A type without the column is named by its
     * identity, its IRI, as a graph with none chosen is (`titleColumn`).
     *
     * **The default is `name`**, because it is the one name every graph we draw already gives it:
     * `schema:name` and `foaf:name` both become a `name` column. With the default empty, every graph a host drew under these preferences was labelled
     * by IRI until somebody looked for the setting. A host whose graphs name things otherwise starts
     * its users there through the tenant policy, as the docs' archive starts at `label`. **What would
     * reverse it:** graphs whose `name` is not what a reader calls the node, which empties this.
     */
    "title-by": {
      kind: "choice",
      label: "Label by",
      default: "name",
      doc: "The column a node is named by: its label, its hover card, its heading in the inspector and the text a search matches. A node without it is named by its IRI.",
      options: { from: "columns" },
    },

    /**
     * **The column the timeline under the graph reads** — Cosmograph's `CosmographTimeline`
     * `accessor`, chosen where the placement's columns are, from the graph's temporal columns: a
     * GraphAr `date` or `timestamp`. The root answers the list (`GraphSection`), by the type the
     * engine reads and never by the values. None draws no timeline.
     */
    "time-by": {
      kind: "choice",
      label: "Timeline",
      default: "",
      doc: "The date or year a timeline under the graph counts, filters by and plays forward. None draws no timeline.",
      options: { from: "temporal-columns" },
    },

    /**
     * The force coefficients, which are preferences and were a second vocabulary.
     *
     * **They are not appearance, and this manifest holds them anyway.** A section's `tokens` are the
     * colours a document may move; its `prefs` are *what the person on the screen decides*, and a
     * reader tuning a layout until it settles is deciding something. They lived in a TS interface
     * with a `DEFAULT_SIM` beside it and six hand-rolled sliders in one showcase's dock — the fourth
     * declaration style in a census of four, for a quarter of the knobs.
     *
     * The bounds are cosmos.gl's useful range rather than its legal one, and a stored value outside
     * them is declined: a slider that used to run to 5 and now stops at 3 must not paint 5 because
     * storage remembers it. These defaults are tuned for a few hundred nodes; a host with a large
     * graph starts its users elsewhere through the tenant policy, rather than by writing values
     * into storage nobody can then reset.
     *
     * **They are offered under Force alone.** Clustered and a half-bound Map run the same layout, so
     * the five still act there; what Clustered offers instead is its one coefficient, the pull, and
     * a panel showing six sliders under a mode that names one was the noise the settings redesign
     * removed. A stored value is kept either way (`when` decides what is drawn, never what
     * resolves). **What would reverse it:** readers tuning the forces of a clustered layout, which
     * puts `neq: "map"` here instead.
     */
    gravity: {
      kind: "range",
      label: "Gravity",
      default: "0.14",
      doc: "Pull toward the centre. It is what stops a disconnected component drifting off the canvas.",
      min: 0,
      max: 0.5,
      step: 0.01,
      when: { pref: "placement", eq: "force" },
    },
    repulsion: {
      kind: "range",
      label: "Repulsion",
      default: "1.1",
      doc: "How hard every point pushes every other. Bigger graphs need less of it, or they never settle.",
      min: 0,
      max: 2,
      step: 0.05,
      when: { pref: "placement", eq: "force" },
    },
    "link-spring": {
      kind: "range",
      label: "Link spring",
      default: "0.6",
      doc: "How hard a link pulls its two ends together.",
      min: 0,
      max: 2,
      step: 0.05,
      when: { pref: "placement", eq: "force" },
    },
    "link-distance": {
      kind: "range",
      label: "Link distance",
      default: "18",
      doc: "The length a link is happy at, in simulation units.",
      min: 2,
      max: 60,
      step: 1,
      when: { pref: "placement", eq: "force" },
    },
    friction: {
      kind: "range",
      label: "Friction",
      default: "0.86",
      doc: "How fast motion decays. Under about 0.7 the layout twitches; near 1 it never stops.",
      min: 0.5,
      max: 0.99,
      step: 0.01,
      when: { pref: "placement", eq: "force" },
    },
    cluster: {
      kind: "range",
      label: "Cluster pull",
      default: "0.1",
      doc: "Pull toward the centre of the vertex's cluster. Zero lets the links decide alone.",
      min: 0,
      max: 1,
      step: 0.05,
      ends: ["Links decide", "Tight groups"],
      when: { pref: "placement", eq: "clustered" },
    },
  },
} as const satisfies SectionManifest;
