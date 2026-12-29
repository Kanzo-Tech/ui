"use client";

import { ark } from "@ark-ui/react/factory";
import { CircleCheckIcon, CircleDashedIcon, CircleStopIcon, CircleXIcon, WrenchIcon } from "lucide-react";
import * as React from "react";
import { type DynamicToolUIPart, getToolName, type ToolUIPart } from "ai";
import {
  Badge,
  type BadgeVariant,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
  Eyebrow,
  JsonTreeView,
  Spinner,
} from "@kanzo-tech/ui";

/** A tool call as the AI SDK streams it. */
export type ToolPart = ToolUIPart | DynamicToolUIPart;
type State = ToolPart["state"];

/** Every word `Tool` draws for a call's state, by the AI SDK's state, and `stopped`. English by default. */
export type ToolTranslations = Record<State | "stopped", string>;

const ENGLISH: ToolTranslations = {
  "input-streaming": "Preparing",
  "input-available": "Running",
  "approval-requested": "Awaiting approval",
  "approval-responded": "Running",
  "output-available": "Done",
  "output-error": "Failed",
  "output-denied": "Denied",
  stopped: "Stopped",
};

/**
 * The AI SDK's own states, drawn — not mapped onto a vocabulary of ours. Four tones are all a
 * reader needs to tell apart (waiting, working, done, failed); the label says which of the SDK's
 * seven it is.
 */
const LOOK: Record<State, Look> = {
  "input-streaming": { tone: "info", working: true, settled: false, failed: false },
  "input-available": { tone: "info", working: true, settled: false, failed: false },
  "approval-requested": { tone: "outline", working: false, settled: false, failed: false },
  "approval-responded": { tone: "info", working: true, settled: false, failed: false },
  "output-available": { tone: "success", working: false, settled: true, failed: false },
  "output-error": { tone: "destructive", working: false, settled: true, failed: true },
  "output-denied": { tone: "destructive", working: false, settled: true, failed: true },
};

/**
 * A call that will never settle: the reader pressed Stop, or a kept transcript was cut mid-call. The
 * AI SDK has no state for it and leaves the part where it was, so it is drawn from `stopped` — neutral,
 * and still, because nothing is running.
 */
const STOPPED: Look = { tone: "outline", working: false, settled: false, failed: false };

interface Look {
  tone: BadgeVariant;
  working: boolean;
  settled: boolean;
  failed: boolean;
}

/**
 * How a call that returned ended, in the host's words: a result can be a failure the SDK cannot see —
 * a program that came back with errors is `output-available` to it. `failed` draws it as a failure.
 */
export interface ToolOutcome {
  label: string;
  failed?: boolean;
}

/** Whether a call in `state` is still working: one left in it once the answer stopped never settles. */
export const working = (state: State) => LOOK[state].working;

const mark = (look: Look) =>
  look === STOPPED ? (
    <CircleStopIcon className="text-muted-foreground" />
  ) : look.failed ? (
    <CircleXIcon className="text-destructive-foreground" />
  ) : look.settled ? (
    <CircleCheckIcon className="text-success-foreground" />
  ) : look.working ? (
    <Spinner className="text-info-foreground" />
  ) : (
    <CircleDashedIcon className="text-muted-foreground" />
  );

const PANEL = "min-w-0 overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs [&_code]:font-mono";

const Ctx = React.createContext<{ part: ToolPart; look: Look; label: string } | null>(null);
const useCall = (name: string) => {
  const call = React.useContext(Ctx);
  if (!call) throw new Error(`${name} must render inside <Tool>`);
  return call;
};

/**
 * One call the model made, bound to its part: state, name, input, output and error are read from
 * it, so a caller passes the part and nothing else.
 *
 * It opens itself when the call has something for the reader — its result once it settles, or, while
 * it awaits approval, what is to be approved: an approval is answered with the call in view — unless
 * the reader has already opened or closed it, in which case their choice stands. The state sits on a wrapper
 * rather than on the collapsible because Ark writes its own `data-state` (`open`/`closed`) there.
 *
 **No card**, as Zed's agent panel draws a tool call: a title line that folds, and the body under it
 * at the column's full width. A bordered card per call boxed each step of the work inside the fold
 * that already groups them, and in a side panel the frame took the width the body needed. *What
 * would reverse it:* a call drawn alone among words, where nothing else sets it apart.
 *
 * `stopped` says the call will never settle; `Chat` derives it, since the part alone cannot say so.
 * `opens={false}` leaves a settled call closed until the reader opens it (an approval still opens): a call that is one step among the work
 * `Chat` folds away, where the answer below it is what is for the reader, not each step's rows.
 */
export function Tool(
  props: Omit<React.ComponentProps<typeof ark.div>, "part"> & {
    part: ToolPart;
    stopped?: boolean;
    opens?: boolean;
    /** How the call ended, read from its result by the host; the state's word, *Done*, without it. */
    outcome?: ToolOutcome;
    translations?: Partial<ToolTranslations>;
  },
) {
  const { part, stopped = false, opens = true, outcome, translations, className, children, slot, ...rest } = props;
  const t = { ...ENGLISH, ...translations };
  const halted = stopped && !LOOK[part.state].settled;
  const told = part.state === "output-available" ? outcome : undefined;
  const look = halted ? STOPPED : told?.failed ? LOOK["output-error"] : LOOK[part.state];
  const asks = !halted && part.state === "approval-requested";
  // A step folded among the work opens only to be approved: its result is not what the reader reads.
  const forReader = asks || (opens && look.settled);
  const [open, setOpen] = React.useState(forReader);
  const touched = React.useRef(false);
  const wasForReader = React.useRef(forReader);

  React.useEffect(() => {
    if (!touched.current && forReader && !wasForReader.current) setOpen(true);
    wasForReader.current = forReader;
  }, [forReader]);

  return (
    <Ctx.Provider value={{ part, look, label: halted ? t.stopped : (told?.label ?? t[part.state]) }}>
      <ark.div
        className={cn("group/tool w-full min-w-0", className)}
        data-failed={look.failed || undefined}
        data-state={part.state}
        data-stopped={look === STOPPED || undefined}
        {...rest}
        data-slot={slot ?? "tool"}
      >
        <Collapsible
          onOpenChange={(details) => {
            touched.current = true;
            setOpen(details.open);
          }}
          open={open}
          slot="tool-collapsible"
        >
          {children ?? (
            <>
              <ToolHeader />
              <ToolContent>
                <ToolInput />
                <ToolOutput />
              </ToolContent>
            </>
          )}
        </Collapsible>
      </ark.div>
    </Ctx.Provider>
  );
}

/**
 * The tool's name, its state as a pill, and the chevron the whole row toggles. Under 16rem — a
 * card in a side panel — the pill keeps its mark and drops its words, so the name is read whole.
 * *What would reverse it:* a state a reader cannot tell from its mark alone.
 */
export function ToolHeader(props: React.ComponentProps<typeof CollapsibleTrigger>) {
  const { className, children, slot, ...rest } = props;
  const { part, look, label } = useCall("ToolHeader");

  return (
    <CollapsibleTrigger
      className={cn(
        "@container -mx-1.5 flex min-h-[24px] w-[calc(100%+--spacing(3))] items-center gap-2 rounded-md px-1.5 py-1 text-sm",
        "transition-colors hover:bg-accent motion-reduce:transition-none!",
        "[&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...rest}
      slot={slot ?? "tool-header"}
    >
      <WrenchIcon className="shrink-0 text-muted-foreground" />
      {/* The tool's name is an identifier, so monospace; a host's line is words, in the page's face. */}
      <span className={cn("min-w-0 flex-1 truncate text-start font-medium", children === undefined && "font-mono")}>
        {children ?? getToolName(part)}
      </span>
      {/* In a narrow header the name is what is read: the state keeps its mark, and its words go to
          the screen reader and the tooltip. */}
      <Badge data-state={part.state} pill size="sm" slot="tool-badge" title={label} variant={look.tone}>
        {mark(look)}
        <span className="@max-[16rem]:sr-only">{label}</span>
      </Badge>
      <CollapsibleIndicator className="shrink-0 text-muted-foreground" />
    </CollapsibleTrigger>
  );
}

export function ToolContent(props: React.ComponentProps<typeof CollapsibleContent>) {
  const { className, slot, ...rest } = props;
  return (
    <CollapsibleContent
      className={cn("flex min-w-0 flex-col gap-3 pt-2 pb-1", className)}
      {...rest}
      slot={slot ?? "tool-content"}
    />
  );
}

function Io(props: { label: string; failed?: boolean; slot: string; children: React.ReactNode }) {
  return (
    <ark.div className={cn("min-w-0", props.failed && "text-destructive-foreground")} data-slot={props.slot}>
      <Eyebrow className="mb-1.5" slot="tool-label">
        {props.label}
      </Eyebrow>
      <ark.div className={cn(PANEL, props.failed && "bg-destructive/7")} data-slot="tool-panel">
        {props.children}
      </ark.div>
    </ark.div>
  );
}

/** What the model passed in; the JSON tree unless `children` draws it. */
export function ToolInput(props: { children?: React.ReactNode; label?: string }) {
  const { part } = useCall("ToolInput");
  if (props.children === undefined && part.input === undefined) return null;
  return (
    <Io label={props.label ?? "Parameters"} slot="tool-input">
      {props.children ?? <JsonTreeView data={part.input} />}
    </Io>
  );
}

/** What came back — or why nothing did. The JSON tree unless `children` draws it. */
export function ToolOutput(props: { children?: React.ReactNode; label?: string }) {
  const { part } = useCall("ToolOutput");
  if (part.state === "output-error" || part.state === "output-denied") {
    return (
      <Io failed label={props.label ?? "Error"} slot="tool-output">
        {part.state === "output-error" ? part.errorText : "The call was not allowed."}
      </Io>
    );
  }
  if (part.state !== "output-available") return null;
  return (
    <Io label={props.label ?? "Result"} slot="tool-output">
      {props.children ?? <JsonTreeView data={part.output} />}
    </Io>
  );
}
