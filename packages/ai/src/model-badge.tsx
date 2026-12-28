"use client";

import { ark } from "@ark-ui/react/factory";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  CloudIcon,
} from "lucide-react";
import type React from "react";
import type { ModelLoad } from "./model-load.js";
import {
  Badge,
  type BadgeVariant,
  Button,
  cn,
  DiagnosticList,
  Popover,
  PopoverBody,
  PopoverContent,
  PopoverTrigger,
  Problem,
  type ProblemProps,
  Progress,
  Spinner,
} from "@kanzo-tech/ui";

/** Every word `ModelBadge` draws. English by default. */
export interface ModelBadgeTranslations {
  /** The badge before anything loads or asks the model. */
  idle: string;
  /** The badge while it downloads and loads; the percentage follows it. */
  loading: string;
  ready: string;
  failed: string;
  /** The badge for a model reached elsewhere: the question leaves the browser. */
  remote: string;
  /** In the popover, before anything loads or asks the model. */
  idleDetail: string;
  /** In the popover, under the bar, while it downloads and loads. */
  loadingDetail: string;
  /** In the popover, once it is loaded. */
  readyDetail: string;
  /** The button that starts a failed load again. */
  retry: string;
}

const ENGLISH: ModelBadgeTranslations = {
  idle: "Model",
  loading: "Preparing the model",
  ready: "Model ready",
  failed: "Model failed",
  remote: "Leaves browser",
  idleDetail: "The model loads on this device when it is first asked.",
  loadingDetail: "The first time, the model downloads to this device; after that it loads from the browser's cache. A question asked now waits for it.",
  readyDetail: "The model runs on this device; a question starts at once.",
  retry: "Try again",
};

/**
 * A model the page does not fetch but reaches — a workspace's, through its server: nothing to load,
 * and one thing to know, that the question leaves the browser. `detail` is the host's words on what
 * goes, and to whom, which the popover holds as it holds a load's progress.
 */
export interface RemoteModel {
  readonly state: "remote";
  readonly detail?: React.ReactNode;
}

const LOOK: Record<
  ModelLoad["state"] | "remote",
  { variant: BadgeVariant; icon: React.ReactNode }
> = {
  idle: { variant: "outline", icon: <CircleDashedIcon aria-hidden /> },
  loading: { variant: "info", icon: <Spinner aria-hidden /> },
  ready: { variant: "success", icon: <CircleCheckIcon aria-hidden /> },
  failed: { variant: "destructive", icon: <CircleXIcon aria-hidden /> },
  remote: { variant: "warning", icon: <CloudIcon aria-hidden /> },
};

export interface ModelBadgeProps
  extends Omit<React.ComponentProps<typeof Badge>, "variant" | "children"> {
  /**
   * Where the picked model stands: `@kanzo-tech/ai/local`'s `localModelLoad`, or the host's own — or,
   * for a model reached elsewhere, `{ state: "remote", detail }`.
   */
  load: ModelLoad | RemoteModel;
  /** Starts the load again — `loadLocalModel`. Offered on a failure the device can recover from. */
  onRetry?: () => void;
  /** The host's words for a failure's code, as `Problem` takes them. */
  describe?: ProblemProps["describe"];
  translations?: Partial<ModelBadgeTranslations>;
}

/**
 * **What to know about the picked model, as a badge** — AI Elements' `Context` in shape: a small
 * trigger that says where the model stands, and the detail behind it. A model the page fetches says
 * *Preparing the model · 42%* while it downloads and loads, *Model ready*, *Model failed*; one it
 * reaches elsewhere says *Leaves browser*. Pressed, it opens the bar with what the wait is, the
 * failure as a `Problem`, or what leaves and to whom. **One badge for both**, beside the picker: a
 * person reads the picked model's state in one place and one shape, whichever model it is.
 *
 * **A popover, not `Context`'s hover card.** A failure carries a retry, and what a hover card holds
 * cannot be reached by the keyboard or on touch; `FindingsBadge` is the same badge-and-popover for the
 * same reason. **No retry for `llm/unavailable`**: that code is the device — no WebGPU, no model served
 * — and a second try ends the same way.
 *
 * ARIA: the badge is a button named by its words, percentage included; Ark's popover gives it
 * `aria-expanded` and `aria-controls`, and moves focus into the content and back.
 */
export function ModelBadge(props: ModelBadgeProps) {
  const { load, onRetry, describe, translations, className, slot, ...rest } =
    props;
  const t = { ...ENGLISH, ...translations };
  const { variant, icon } = LOOK[load.state];
  const percent =
    load.state === "loading" ? Math.round(load.progress * 100) : null;
  const recoverable =
    load.state === "failed" &&
    (load.error as { code?: unknown } | null)?.code !== "llm/unavailable";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Badge
          asChild
          className={cn("tabular-nums", className)}
          data-load={load.state}
          pill
          variant={variant}
          {...rest}
          slot={slot ?? "model-badge"}
        >
          <ark.button type="button">
            {icon}
            {t[load.state]}
            {percent !== null && ` · ${percent}%`}
          </ark.button>
        </Badge>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(22rem,calc(100vw-2rem))] text-sm"
        slot="model-badge-content"
      >
        {/* `PopoverBody` pads it: the content alone sets its words against the popover's border. */}
        <PopoverBody className="flex flex-col gap-3">
          {load.state === "loading" && (
            <>
              <Progress value={percent ?? 0} />
              {/* Our words, not the engine's: WebLLM's `text` is a log line («Fetching param
                  cache[19/45]: 912MB fetched. 42% completed») that repeats the bar and names its cache. */}
              <p className="text-muted-foreground">{t.loadingDetail}</p>
            </>
          )}
          {load.state === "idle" && (
            <p className="text-muted-foreground">{t.idleDetail}</p>
          )}
          {load.state === "ready" && (
            <p className="text-muted-foreground">{t.readyDetail}</p>
          )}
          {load.state === "remote" && load.detail}
          {load.state === "failed" && (
            <DiagnosticList>
              <Problem describe={describe} error={load.error}>
                {onRetry && recoverable && (
                  <Button onClick={onRetry} size="sm" variant="outline">
                    {t.retry}
                  </Button>
                )}
              </Problem>
            </DiagnosticList>
          )}
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
}
