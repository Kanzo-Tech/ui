// @kanzo-tech/ui — the shared design-system surface.
//
// `simples/` are adopted from Shark UI and rebranded to our tokens — adopted, not vendored:
// where we diverge, `shark-parity.divergences.ts` records the measurement that justifies it, and
// the solid focus ring is not a diff to reconcile. `composites/` and `layouts/` are ours. Everything runs on
// Ark UI + tailwind-variants + tokens + tw-animate-css.
//
// Admission rule: nothing that knows about RDF / SHACL / fossil / graphs / auth.

// ── Theming (APPEARANCE) — KanzoThemeProvider + live Preferences selector ───
// There is exactly one provider: KanzoThemeProvider, below. It writes the theme attributes to
// <html>, which is the only place they reach Ark's portaled overlays (Dialog, Popover, Menu,
// Select, Tooltip…) — those render into document.body, outside any wrapper element.
export type {
  Appearance,
  KanzoDensity,
  // A data shape and not a React one: the pre-hydration script reads the same catalogue, and it
  // never sees this package.
  ThemeOption,
} from "@kanzo-tech/theme";
export { KanzoThemeProvider, useKanzoTheme, cookieStorageAdapter } from "./theme/kanzo-theme-provider.js";
export type {
  KanzoThemeProviderProps,
  ThemePrefs,
  ThemeStorage,
} from "./theme/kanzo-theme-provider.js";
// SSR anti-FOUC pre-hydration script (see ./theme/theme-script.ts for framework recipes).
export { themeScript } from "./theme/theme-script.js";
export type { ThemeScriptOptions } from "./theme/theme-script.js";
export {
  // Flat parts — these survive the RSC client boundary; a namespace's statics do not. There is no
  // all-in-one: the trigger and the panel under the root are the host's to arrange.
  PreferencesRoot,
  PreferencesTrigger,
  PreferencesPanel,
  PreferencesField,
  PreferencesFieldSet,
  // A preference is a part, `<Pref name>`, and its state, `usePref` — Ark's split. Every section
  // drawn whole is `PreferencesSections`, which is made of the part. There is no per-axis export and
  // no standalone theme picker, so a host cannot mount a control for a value the theme owns.
  Pref,
  usePref,
  PreferencesSections,
} from "./composites/preferences.js";
export type {
  PrefName,
  PrefProps,
  PrefState,
  PrefValue,
  PreferencesPanelProps,
  PreferencesRootProps,
  PreferencesSectionsProps,
  PreferencesTranslations,
  PreferencesTriggerProps,
  Register,
} from "./composites/preferences.js";
// What only a section's owner knows — its lists and its pictures — for the subtree beneath it.
export { SectionProvider } from "./theme/section-context.js";
export type { PrefSpecimen, SectionProviderProps } from "./theme/section-context.js";
export { ThemePreview } from "./composites/theme-preview.js";
export type { ThemePreviewProps } from "./composites/theme-preview.js";
// What a check found: one result or a group sharing a rule, an item for each, and a badge that tallies
// them — a SHACL report in Discover and a compiler's diagnostics in a recipe editor alike.
export { groupFindings, tallyFindings } from "./lib/findings.js";
export type {
  Finding,
  FindingGroup,
  FindingRule,
  FindingSeverity,
  FindingTally,
} from "./lib/findings.js";
export {
  FindingsActions,
  FindingsBadge,
  FindingsContent,
  FindingsGroup,
  FindingsHeader,
  FindingsItem,
  FindingsList,
  FindingsRoot,
  FindingsSource,
  FindingsTally,
} from "./composites/findings.js";
export type {
  DescribePlace,
  FindingAction,
  FindingsTranslations,
  FindingPlace,
  FindingsBadgeProps,
  FindingsGroupProps,
  FindingsItemProps,
  FindingsListProps,
  FindingsRootProps,
  FindingsTallyProps,
} from "./composites/findings.js";
// A failure, shown — any thrown value, read for the coded error's shared fields: a host's every
// error view and the graph's failure overlay in the docs.
export { Problem } from "./composites/problem.js";
export type { ProblemDescription, ProblemProps, ProblemTranslations } from "./composites/problem.js";
export { MadeWith } from "./composites/made-with.js";
export type { MadeWithProps, MadeWithTranslations } from "./composites/made-with.js";

// A question put to the person, answered by picking — a `FieldSet` — on its own, as a guided chat
// asks one per turn, or in a `Questionnaire`, the sequence over Ark's Steps machine that asks
// several. Flat parts for the same RSC reason `Preferences` is flat.
export {
  Question,
  QuestionPrompt,
  QuestionDescription,
  QuestionError,
  QuestionChoices,
  QuestionChoice,
  QuestionInput,
  QuestionTextarea,
  useQuestion,
} from "./composites/question.js";
export type {
  QuestionAnswer,
  QuestionProps,
  QuestionChoicesProps,
  QuestionChoiceProps,
  QuestionTranslations,
  QuestionnaireQuestion,
} from "./composites/question.js";
export {
  Questionnaire,
  QuestionnaireProgress,
  QuestionnaireActions,
  QuestionnairePrevious,
  QuestionnaireSkip,
  QuestionnaireNext,
  QuestionnaireSubmit,
  useQuestionnaire,
} from "./composites/questionnaire.js";
export type {
  QuestionnaireAnswers,
  QuestionnaireProps,
  QuestionnaireActionsProps,
  QuestionnaireTranslations,
} from "./composites/questionnaire.js";

// A `Combobox` that knows what a language tag is: names in their own language, and what counts as
// one. Not a `simples/` file — Shark has none, and this is not a fixed arrangement of Combobox
// parts but a vocabulary over them.
export { LanguagePicker } from "./composites/language-picker.js";
export type { LanguagePickerProps, LanguagePickerTranslations } from "./composites/language-picker.js";

// ── Utilities ────────────────────────────────────────────────────────────────
export { cn } from "./lib/cn.js";

// Token colour, for any surface that paints from `--*` onto something CSS cannot reach — a canvas,
// a WebGL graph, a plot. Root barrel and not `@kanzo-tech/analytics`, because none of it imports an engine:
// the placement rule is "a part belongs on a subpath only if it imports that subpath's engine", and
// this used to fail it in the direction that costs the most — a graph installing DuckDB and Mosaic
// for twelve lines of arithmetic. `resolveTokenColor` and `useThemeTick` are a pair: resolve the
// token against the live element, and do it again when the theme moves.
export {
  CHART_SLOTS,
  categoricalCapacity,
  categoricalColor,
  resolveTokenColor,
} from "./lib/token-color.js";
export { useChartCapacity, useThemeTick } from "./lib/theme-tick.js";

// Two hooks for a control whose owner is somewhere else: a `Combobox` over a source that is
// fetched, and a text control whose owner is expensive to write to. Neither knows what the item
// or the owner is.
export { useAsyncCollection } from "./lib/use-async-collection.js";
export type { AsyncCollection, AsyncCollectionOptions } from "./lib/use-async-collection.js";
export { useDebouncedCommit } from "./lib/use-debounced-commit.js";
export type { DebouncedCommit } from "./lib/use-debounced-commit.js";

// The one keyboard listener a part registers on the window, so a sibling package's key agrees with
// ours on what a key is and on the rule that a key pressed while typing is the field's.
export { useHotkey } from "./lib/use-hotkey.js";
export { useKeyed } from "./lib/use-keyed.js";
export type { Hotkey, HotkeyOptions } from "./lib/use-hotkey.js";

// Whether a box cuts its own text off, so a part shows the rest on hover only when there is a rest.
export { useOverflowing } from "./lib/use-overflowing.js";

// Ark collection helpers — required by consumers to build the `collection` that
// Select / Combobox demand (Ark's own list-collection utilities, surfaced here so
// downstreams don't need a direct @ark-ui/react dependency).
export {
  createListCollection,
  useListCollection,
} from "@ark-ui/react/collection";
export type { ListCollection, CollectionItem } from "@ark-ui/react/collection";
// `useFilter` completes the collection-filtering trio the `Command`/Combobox pattern needs.
export { useFilter } from "@ark-ui/react/locale";

// The same rule as `createListCollection`, one machine along: `DatePicker` takes a `DateValue[]`,
// and nothing else in the barrel can build one. `DateField` used to be the only ISO-string
// adapter and it was cut, which left the machine unusable without a direct
// `@internationalized/date` dependency — an implementation detail of Ark's date machine, not
// something a consumer of `Button` should have to install. `parseDate` (`"2026-07-31"`), `parseDateTime` (`"2026-07-31T18:30"`, for a picker with a
// `granularity`) and the value type are exactly what that adapter needed; nothing more is re-exported until a second
// caller asks for it.
export { parseDate, parseDateTime } from "@internationalized/date";
export type { DateValue } from "@internationalized/date";

// ── simples — adopted from Shark UI (flat compound API) ──────────────────────
export * from "./simples/accordion.js";
export * from "./simples/action-bar.js";
export * from "./simples/alert.js";
export * from "./simples/alert-dialog.js";
export * from "./simples/avatar.js";
export * from "./simples/badge.js";
export * from "./simples/breadcrumb.js";
export * from "./simples/button.js";
export * from "./simples/button-group.js";
export * from "./simples/calendar.js";
export * from "./simples/card.js";
export * from "./simples/checkbox.js";
export * from "./simples/client-only.js";
export * from "./simples/clipboard.js";
export * from "./simples/download-trigger.js";
export * from "./simples/color-picker.js";
export * from "./simples/collapsible.js";
export * from "./simples/combobox.js";
export * from "./simples/command.js";
export * from "./simples/data-list.js";
export * from "./simples/date-picker.js";
export * from "./simples/dialog.js";
export * from "./simples/diagnostic.js";
export * from "./simples/editable.js";
export * from "./simples/eyebrow.js";
export * from "./simples/field.js";
export * from "./simples/file-upload.js";
export * from "./simples/float.js";
export * from "./simples/format.js";
export * from "./simples/highlight.js";
export * from "./simples/hover-card.js";
export * from "./simples/input.js";
export * from "./simples/input-group.js";
export * from "./simples/item.js";
export * from "./simples/json-tree-view.js";
export * from "./simples/kbd.js";
export * from "./simples/listbox.js";
export * from "./simples/locale.js";
export * from "./simples/menu.js";
export * from "./simples/native-select.js";
export * from "./simples/number-input.js";
export * from "./simples/pagination.js";
export * from "./simples/password-input.js";
export * from "./simples/popover.js";
export * from "./simples/progress.js";
export * from "./simples/prose.js";
export * from "./simples/radio-group.js";
export * from "./simples/rating.js";
export * from "./simples/segment-group.js";
export * from "./simples/resizable.js";
export * from "./simples/scroll-area.js";
export * from "./simples/select.js";
export * from "./simples/sheet.js";
export * from "./simples/separator.js";
export * from "./simples/show.js";
export * from "./simples/skeleton.js";
export * from "./simples/skip-nav.js";
export * from "./simples/slider.js";
export * from "./simples/spinner.js";
export * from "./simples/stat.js";
export * from "./simples/suggestions.js";
export * from "./simples/swatch.js";
export * from "./simples/status.js";
export * from "./simples/steps.js";
export * from "./simples/switch.js";
export * from "./simples/table.js";
export * from "./simples/tabs.js";
export * from "./simples/tags-input.js";
export * from "./simples/textarea.js";
export * from "./simples/toast.js";
export * from "./simples/toggle.js";
export * from "./simples/toggle-group.js";
export * from "./simples/tooltip.js";
export * from "./simples/tour.js";
export * from "./simples/tree-view.js";

// ── simples — bespoke (no Shark equivalent) ─────────────────────────────────
// GhostEditor / CodeEditor deliberately live ONLY on the `/editor` subpath: they import
// @codemirror/*, which is an OPTIONAL peer. Re-exporting them here made the root barrel
// statically import CodeMirror, so `import { Button } from "@kanzo-tech/ui"` failed outright
// for every consumer that had not installed it. Do not add them back.
export { Link } from "./simples/link.js";
export type { LinkProps } from "./simples/link.js";
export { FieldArray } from "./simples/field-array.js";
export type { FieldArrayProps } from "./simples/field-array.js";
// No `CardRadioGroup`. A card radio is `RadioGroupCard` — `radio-group.tsx`'s own item styled off
// `data-[state=checked]`, which is rung 1 of the ladder and was already built. The monolith added a
// grid and an `options: CardRadioOption[]` array over it: a layout tree written as an attribute,
// which is the shape `SidebarIdentity` argues against in writing. The grid moved to the primitive.
//
// No `TextField` / `NumberField` / `DateField` / `EmptyState` / `Ribbon` either — five
// pre-arrangements over parts that all ship. See the tombstones in `index.test.ts` for which parts.
// The one surface behind every facet filter. Lives in the root barrel because its two consumers
// must not see each other: `/table` would drag in Mosaic, `@kanzo-tech/analytics`' filter bar
// would drag in TanStack. It is presentational, so it needs neither.
export { FacetFilter } from "./simples/facet-filter.js";
export type { FacetFilterProps, FacetFilterItem } from "./simples/facet-filter.js";

// ── composites ───────────────────────────────────────────────────────────────
// No `LinkComponent` / `DefaultLink`. They were the routing seam for five composites that took a
// trail, a menu or a nav as an array prop; all five are gone, and the seam a hand-composed nav uses
// is `asChild` on the part that renders the anchor — which reaches every part, not the one the prop
// was wired to. `DefaultLink` was also a second component emitting `data-slot="link"`, against
// `Link`, which is the styled one.
export {
  ShellRoot,
  ShellHeader,
  ShellBody,
  ShellAside,
  ShellMain,
  ShellFooter,
} from "./layouts/shell.js";
export type { ShellAsideProps } from "./layouts/shell.js";
export { ShellDockSwitcher, ShellDockItem } from "./layouts/shell-dock.js";
export type { ShellDockSwitcherProps, ShellDockItemProps } from "./layouts/shell-dock.js";
export {
  SectionRoot,
  SectionHeader,
  SectionIcon,
  SectionTitleGroup,
  SectionTitle,
  SectionDescription,
  SectionActions,
  SectionBody,
  SectionFooter,
} from "./layouts/section.js";
export type {
  SectionRootProps,
  SectionHeaderProps,
  SectionTitleProps,
  SectionBodyProps,
} from "./layouts/section.js";
export {
  EmptyRoot,
  EmptyHeader,
  EmptyIndicator,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "./layouts/empty.js";
export type { EmptyIndicatorProps } from "./layouts/empty.js";
export { GatedRoot, GatedContent, GatedBadge } from "./layouts/gated.js";
export type { GatedBadgeProps } from "./layouts/gated.js";
export * from "./composites/sidebar.js";
// Server-safe: a layout reads the preference cookie into `SidebarProvider`'s `defaultOpen`.
export { SIDEBAR_COOKIE_NAME, parseSidebarCookie } from "./composites/sidebar-cookie.js";
export {
  SidebarIdentity,
  SidebarIdentityAvatar,
  SidebarIdentityDescription,
  SidebarIdentityIcon,
  SidebarIdentityLabel,
  SidebarIdentityText,
} from "./composites/sidebar-identity.js";
export type { SidebarIdentityProps } from "./composites/sidebar-identity.js";
// The one piece of a navigation column that is logic rather than markup. The column itself is
// composed from `SidebarMenu*` — see the note on the deleted composites below.
export { isActivePath } from "./lib/is-active-path.js";
// No `SidebarNav`, `SidebarUser`, `InstanceSwitcher` or `Breadcrumbs`.
//
// Each took its layout tree as an array or record of `ReactNode`s — a shape you cannot reorder,
// wrap, spread a prop onto, or `asChild`. `SidebarIdentity`'s own doc comment above argues the case
// in full, and two of the four handed their record straight back into `SidebarIdentity`.
// `SidebarUser` and `InstanceSwitcher` were additionally the same component under two names, down
// to a byte-identical chevron and copy-pasted justification comments; `Breadcrumbs` had to invent
// `BreadcrumbEntry` because `BreadcrumbItem` was taken, which is a component arguing against
// itself.
//
// What each one did survives: the parts are all exported, `Breadcrumb` now carries the `min-w-0`
// that only the composite had, and the prefix-match above is the trap nobody should re-derive.

// ── layouts ──────────────────────────────────────────────────────────────────
// CodeEditor → `@kanzo-tech/ui/editor` (see the GhostEditor note above).
