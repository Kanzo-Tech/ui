"use client";

import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { createListCollection } from "@ark-ui/react/collection";
import { ChartColumnIcon, GaugeIcon, Rows3Icon, type LucideIcon } from "lucide-react";
import {
  Listbox,
  ListboxContent,
  ListboxItem,
  ListboxItemIndicator,
  ListboxItemText,
  ListboxLabel,
} from "../simples/listbox.js";
import { Field, FieldLabel } from "../simples/field.js";
import { Input } from "../simples/input.js";
import { RadioGroup, RadioGroupCard, RadioGroupLabel } from "../simples/radio-group.js";
import { Switch } from "../simples/switch.js";
import { CHART_TYPE } from "./chart-card.js";
import {
  DASHBOARD_CHART_TYPES,
  AXIS_TITLE_CHARS,
  BAR_LIMIT,
  TILE_ROWS,
  UNIT_CHARS,
  canShowShare,
  channelFields,
  valueAxis,
  normalizeCard,
  trendFields,
  type ChartTile,
  type DashboardChartType,
  type StatTile,
  type Tile,
  type TileKind,
  type ValueFormat,
} from "./dashboard-spec.js";
import type { FieldStat } from "./field-stats.js";
import { MeasurePick, NONE, Pick, fieldOptions } from "./tile-controls.js";

/**
 * **How each kind of tile is edited** — its name, icon and hint in the kind picker, and the fields
 * its editor asks for. One row per kind, mapped over `TileKind` like `KINDS` and `TILE_VIEWS`. The
 * editor's code: `Dashboard` reaches it only through a lazy import, so a read-only dashboard never
 * loads it.
 */

/** What a kind's editor fields are handed: the draft, and where its next value goes. */
export interface TileFieldsProps<T extends Tile> {
  tile: T;
  fields: readonly FieldStat[];
  onChange: (tile: Tile) => void;
}

export interface TileEditorRow<T extends Tile> {
  label: string;
  icon: LucideIcon;
  hint: string;
  Fields: (props: TileFieldsProps<T>) => React.ReactNode;
}

const SHOWN = ["5", "10", "25", "50", "100"];
const ORDERS = [
  { value: "value-desc", label: "Highest first" },
  { value: "value-asc", label: "Lowest first" },
  { value: "label-asc", label: "A → Z" },
  { value: "label-desc", label: "Z → A" },
];

/** How many bars a bar chart shows, and in which order: its navigation. Unset, the dozen highest. */
function BarsPick({ tile, onChange }: { tile: ChartTile; onChange: (tile: ChartTile) => void }) {
  const top = tile.top === undefined ? "default" : String(tile.top);
  const shown = [
    { value: "default", label: `${BAR_LIMIT} (default)` },
    ...[...new Set([...SHOWN, top].filter((v) => v !== "default" && v !== String(TILE_ROWS)))]
      .sort((a, b) => Number(a) - Number(b))
      .map((value) => ({ value, label: value })),
    { value: String(TILE_ROWS), label: "All" },
  ];
  const order = tile.sort ? `${tile.sort.by}-${tile.sort.dir}` : "value-desc";
  return (
    <div className="grid grid-cols-2 gap-2" data-slot="bar-navigation">
      <Pick
        label="Show"
        onChange={(value) => onChange({ ...tile, top: value === "default" ? undefined : Number(value) })}
        options={shown}
        value={top}
      />
      <Pick
        label="Order"
        onChange={(value) => {
          const [by, dir] = value.split("-") as ["value" | "label", "asc" | "desc"];
          onChange({ ...tile, sort: by === "value" && dir === "desc" ? undefined : { by, dir } });
        }}
        options={ORDERS}
        value={order}
      />
    </div>
  );
}

type Editors = { [K in TileKind]: TileEditorRow<Extract<Tile, { kind: K }>> };

/** A free-text label on a tile — a figure's unit, an axis's title. Emptied, it is gone from the spec. */
function TextInput({
  label,
  placeholder,
  maxLength,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  maxLength: number;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Field className="gap-1">
      <FieldLabel className="text-xs">{label}</FieldLabel>
      <Input
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value.trim() || undefined)}
        placeholder={placeholder}
        size="sm"
        value={value ?? ""}
      />
    </Field>
  );
}

const FORMATS = [
  { value: "auto", label: "Automatic" },
  { value: "integer", label: "Whole number" },
  { value: "decimal", label: "Decimal" },
  { value: "percent", label: "Percent" },
];

const PLACES = [
  { value: "bottom", label: "Bottom" },
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "none", label: "Hidden" },
];

const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-muted-foreground text-xs">{children}</p>;

/**
 * One end of the value axis, as the axis writes it: a percent is typed as one, *25* for 0.25, and
 * kept as the value. Typed text stays while it is not a number yet (*-*, *0.*); emptied, the end is
 * the data's again.
 */
function BoundInput({
  label,
  value,
  factor,
  disabled,
  onChange,
}: {
  label: string;
  value: number | undefined;
  factor: number;
  disabled?: boolean;
  onChange: (value: number | undefined) => void;
}) {
  const shown = value === undefined ? "" : String(Number((value * factor).toPrecision(12)));
  const [text, setText] = useState(shown);
  useEffect(() => {
    setText((current) => (Number(current) * 1 === Number(shown) && current.trim() !== "" ? current : shown));
  }, [shown]);
  return (
    <Field className="gap-1">
      <FieldLabel className="text-xs">{label}</FieldLabel>
      <Input
        disabled={disabled}
        inputMode="decimal"
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const n = Number(next.replace(",", "."));
          if (next.trim() === "") onChange(undefined);
          else if (Number.isFinite(n)) onChange(n / factor);
        }}
        placeholder="Auto"
        size="sm"
        value={text}
      />
    </Field>
  );
}

/**
 * **Values, axes and legend**: how the value axis writes and spans its numbers, and where a chart
 * with series puts its legend. What the chart's type and series refuse (`valueAxis`) is greyed out,
 * with the reason under it.
 */
function ValuesFields({ tile, fields, onChange }: TileFieldsProps<ChartTile>) {
  const adjust = (next: ChartTile) => {
    const valid = normalizeCard(next, fields);
    if (valid) onChange(valid);
  };
  const axis = valueAxis(tile);
  const raw = tile.type === "dot" || tile.type === "regression";
  const fromBase = !raw && tile.type !== "line";
  const field = fields.find((f) => f.name === tile.y.field);
  // A scatter's log scale needs its field above 0, or a minimum that is.
  const logOk = axis.log && (!raw || (tile.min ?? field?.min ?? 1) > 0);
  // A share is written as a percent unless the card says otherwise: its ends are typed as one too.
  const factor = (tile.format ?? (tile.showAs ? "percent" : undefined)) === "percent" ? 100 : 1;
  const shareable = canShowShare(tile);
  // A minimum not under the maximum is not kept — the spec refuses it — and the draft keeps the last valid pair.
  const [crossed, setCrossed] = useState(false);
  const bound = (end: "min" | "max") => (n: number | undefined) => {
    const next = { ...tile, [end]: n };
    const refused = next.min !== undefined && next.max !== undefined && next.min >= next.max;
    setCrossed(refused);
    if (!refused) adjust(next);
  };

  return (
    <div className="flex flex-col gap-2 border-t pt-3" data-slot="value-axis-fields">
      <p className="font-medium text-xs">Values, axes and legend</p>
      {tile.type === "bar" ? (
        <Pick
          label="Show as"
          onChange={(value) => adjust({ ...tile, showAs: value === "total" ? "percentOfTotal" : undefined })}
          options={[
            { value: "value", label: "Value" },
            { value: "total", label: "% of total", disabled: !shareable },
          ]}
          value={tile.showAs ? "total" : "value"}
        />
      ) : null}
      {tile.type === "bar" && !shareable ? <Hint>% of total takes a count or a sum: an average's parts do not add up to its whole.</Hint> : null}
      {tile.showAs ? <Hint>Each bar over all the rows under the filter, the bars not shown too.</Hint> : null}
      <div className="grid grid-cols-2 gap-2">
        <Pick
          label="Number format"
          onChange={(value) => adjust({ ...tile, format: value === "auto" ? undefined : (value as ValueFormat) })}
          options={FORMATS}
          value={tile.format ?? "auto"}
        />
        <Pick
          label="Scale"
          onChange={(value) => adjust({ ...tile, scale: value === "log" ? "log" : undefined })}
          options={[
            { value: "linear", label: "Linear" },
            { value: "log", label: "Logarithmic", disabled: !logOk },
          ]}
          value={tile.scale ?? "linear"}
        />
      </div>
      {tile.format === "percent" ? <Hint>For values from 0 to 1: 0.25 shows as 25%.</Hint> : null}
      {!axis.log && tile.type === "histogram" ? <Hint>A histogram has no log scale: its empty bins count 0.</Hint> : null}
      {!axis.log && tile.type !== "histogram" && !tile.showAs ? <Hint>A stacked chart has no log scale: its parts add up from 0.</Hint> : null}
      {axis.log && !logOk ? <Hint>A log scale needs values above 0: {tile.y.field} has 0 or less. Set a minimum above 0 first.</Hint> : null}
      {tile.scale === "log" ? (
        <Hint>{fromBase ? "Bars start at 1, or at the minimum. " : ""}Values of 0 or less are not drawn.</Hint>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <BoundInput disabled={!axis.min} factor={factor} label="Minimum" onChange={bound("min")} value={tile.min} />
        <BoundInput factor={factor} label="Maximum" onChange={bound("max")} value={tile.max} />
      </div>
      {!axis.min ? <Hint>A stacked chart starts at 0.</Hint> : null}
      {crossed ? <p className="text-destructive text-xs">The minimum has to be below the maximum.</p> : null}
      {raw || tile.type === "line" ? (
        <Switch
          checked={tile.zero === true}
          disabled={!axis.zero}
          onCheckedChange={({ checked }) => adjust({ ...tile, zero: checked || undefined })}
        >
          Start at zero
        </Switch>
      ) : null}
      {tile.color ? (
        <Pick
          label="Legend"
          onChange={(value) => adjust({ ...tile, legend: value === "bottom" ? undefined : (value as ChartTile["legend"]) })}
          options={PLACES}
          value={tile.legend ?? "bottom"}
        />
      ) : null}
    </div>
  );
}

function ChartFields({ tile, fields, onChange }: TileFieldsProps<ChartTile>) {
  // A written title describes the encodings it was written for; changing them retires it.
  const set = (next: ChartTile) => {
    const valid = normalizeCard({ ...next, title: undefined }, fields);
    if (valid) onChange(valid);
  };
  const optional = (channel: "color" | "facet") => [
    { value: NONE, label: "None" },
    ...fieldOptions(channelFields(tile.type, channel, fields).filter((f) => f.name !== tile.x)),
  ];
  const rows = tile.type === "dot" || tile.type === "regression";

  return (
    <>
      <RadioGroup columns={3} onValueChange={(d) => d.value && set({ ...tile, type: d.value as DashboardChartType })} value={tile.type}>
        <RadioGroupLabel className="col-span-full text-xs">Mark</RadioGroupLabel>
        {DASHBOARD_CHART_TYPES.map((type) => {
          const { label, icon: Icon } = CHART_TYPE[type];
          return (
            <RadioGroupCard
              className="items-center py-2"
              disabled={normalizeCard({ ...tile, type }, fields) === null}
              key={type}
              value={type}
            >
              <Icon className="size-4" />
              <span className="text-xs">{label}</span>
            </RadioGroupCard>
          );
        })}
      </RadioGroup>
      <div className="grid grid-cols-2 gap-2">
        <Pick
          label={rows ? "X" : tile.type === "bar" ? "Group by" : "Along"}
          onChange={(x) => set({ ...tile, x })}
          options={fieldOptions(channelFields(tile.type, "x", fields))}
          value={tile.x}
        />
        {rows ? (
          <Pick
            label="Y"
            onChange={(field) => set({ ...tile, y: { op: "value", field } })}
            options={fieldOptions(channelFields(tile.type, "y", fields).filter((f) => f.name !== tile.x))}
            value={tile.y.field ?? ""}
          />
        ) : null}
      </div>
      {rows ? null : <MeasurePick fields={fields} measure={tile.y} onChange={(y) => set({ ...tile, y })} />}
      {tile.type === "bar" ? <BarsPick onChange={onChange} tile={tile} /> : null}
      <TextInput
        label="Horizontal axis title"
        maxLength={AXIS_TITLE_CHARS}
        onChange={(xTitle) => onChange({ ...tile, xTitle })}
        placeholder="Latitude (degrees)"
        value={tile.xTitle}
      />
      <TextInput
        label="Vertical axis title"
        maxLength={AXIS_TITLE_CHARS}
        onChange={(yTitle) => onChange({ ...tile, yTitle })}
        placeholder="Airports"
        value={tile.yTitle}
      />
      <div className="grid grid-cols-2 gap-2">
        {optional("color").length > 1 ? (
          <Pick
            label="Series"
            onChange={(color) => set({ ...tile, color: color === NONE ? undefined : color })}
            options={optional("color")}
            value={tile.color ?? NONE}
          />
        ) : null}
        {optional("facet").length > 1 ? (
          <Pick
            label="Split into panels"
            onChange={(facet) => set({ ...tile, facet: facet === NONE ? undefined : facet })}
            options={optional("facet")}
            value={tile.facet ?? NONE}
          />
        ) : null}
      </div>
      <ValuesFields fields={fields} onChange={onChange} tile={tile} />
    </>
  );
}

function StatFields({ tile, fields, onChange }: TileFieldsProps<StatTile>) {
  return (
    <>
      <MeasurePick fields={fields} measure={tile.measure} onChange={(measure) => onChange({ ...tile, measure })} />
      {tile.measure.op === "share" ? null : (
        <TextInput label="Unit" maxLength={UNIT_CHARS} onChange={(unit) => onChange({ ...tile, unit })} placeholder="€, km, ft…" value={tile.unit} />
      )}
      <Pick
        label="Trend along"
        onChange={(value) => onChange({ ...tile, trend: value === NONE ? undefined : value })}
        options={[{ value: NONE, label: "None" }, ...fieldOptions(trendFields(fields))]}
        value={tile.trend ?? NONE}
      />
      {tile.measure.op === "count" ? null : (
        <div className="flex flex-col gap-1" data-slot="stat-basis-fields">
          <Switch checked={tile.showBase === true} onCheckedChange={({ checked }) => onChange({ ...tile, showBase: checked || undefined })}>
            Show the rows it reads
          </Switch>
          <Switch
            checked={tile.showExcluded === true}
            onCheckedChange={({ checked }) => onChange({ ...tile, showExcluded: checked || undefined })}
          >
            Show the rows it leaves out
          </Switch>
        </div>
      )}
    </>
  );
}

/** The fields as a multiple choice; a newly ticked column goes last, so the order is the reader's. */
function ColumnsPick({
  columns,
  fields,
  onChange,
}: {
  columns: readonly string[];
  fields: readonly FieldStat[];
  onChange: (columns: string[]) => void;
}) {
  const collection = useMemo(
    () => createListCollection({ items: fields.map((f) => f.name), itemToValue: (name) => name, itemToString: (name) => name }),
    [fields],
  );
  return (
    <Listbox
      collection={collection}
      onValueChange={(d) => onChange([...columns.filter((c) => d.value.includes(c)), ...d.value.filter((c) => !columns.includes(c))])}
      selectionMode="multiple"
      value={[...columns]}
    >
      <ListboxLabel className="text-xs">Columns</ListboxLabel>
      <ListboxContent className="max-h-56 overflow-y-auto rounded-field border p-1">
        {collection.items.map((name) => (
          <ListboxItem item={name} key={name}>
            <ListboxItemText>{name}</ListboxItemText>
            <ListboxItemIndicator />
          </ListboxItem>
        ))}
      </ListboxContent>
    </Listbox>
  );
}

export const TILE_EDITORS: Editors = {
  stat: { label: "Figure", icon: GaugeIcon, hint: "One number and its trend", Fields: StatFields },
  chart: { label: "Chart", icon: ChartColumnIcon, hint: "A measure by a field", Fields: ChartFields },
  table: {
    label: "Table",
    icon: Rows3Icon,
    hint: "The rows, as columns",
    Fields: ({ tile, fields, onChange }) => (
      <ColumnsPick columns={tile.columns} fields={fields} onChange={(columns) => onChange({ ...tile, columns })} />
    ),
  },
};

/** The editor fields of a tile of any kind. */
export function TileFields(props: TileFieldsProps<Tile>) {
  const { Fields } = TILE_EDITORS[props.tile.kind] as TileEditorRow<Tile>;
  return <Fields {...props} />;
}
