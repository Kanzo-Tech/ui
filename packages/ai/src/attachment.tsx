"use client";

import { FileIcon, XIcon } from "lucide-react";
import type React from "react";
import { cn, InputGroupButton, Tooltip, TooltipContent, TooltipTrigger } from "@kanzo-tech/ui";

/** Every word `Attachment` draws. English by default. */
export interface AttachmentTranslations {
  /** The cross's accessible name, given the attachment's name. */
  remove: (name: string) => string;
}

const ENGLISH: AttachmentTranslations = { remove: (name) => `Remove ${name}` };

/**
 * A row of attachments, wrapping: the files a message carries, under it once sent. In the composer
 * the row is `PromptInputHeader`, which is this row with the field's focus behaviour, and the host's
 * **+** goes first in it, as Zed's agent panel puts it.
 */
export const Attachments = (props: React.ComponentProps<"div">) => {
  const { className, slot, ...rest } = props;
  return <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)} {...rest} data-slot={slot ?? "attachments"} />;
};

export interface AttachmentProps extends Omit<React.ComponentProps<"span">, "children"> {
  /** What is drawn: a short name, a file's base name — *shop.shex*. It truncates. */
  name: string;
  /** What the name stands for — the path, where it comes from — in a tooltip. */
  detail?: React.ReactNode;
  /** In place of the file icon: a vocabulary's, a connection's. */
  icon?: React.ReactNode;
  /** Draws the cross, in the composer. A sent message's attachments have none. */
  onRemove?: () => void;
  translations?: Partial<AttachmentTranslations>;
}

/**
 * **One attachment, compact** — a file a message will carry, or carried. AI Elements' `Attachment`
 * in its `inline` variant (icon, name, a remove button that appears on hover), drawn as Zed's agent
 * panel draws a context pill: a thin dashed border, square corners rounded a little, the icon and the
 * name in the muted colour, so the row reads as what the message rests on and not as text in it.
 *
 * The cross takes the icon's place, on hover and on keyboard focus, and always under a coarse
 * pointer, which has no hover to reveal it: no circle behind it, and the pill keeps its width, so
 * nothing under the pointer moves. It lay over the end of the name, on the background's colour,
 * and covered the name it removed (Ángel: "bastante feo lo de hover, la verdad, la x"); a space kept
 * for it beside the name read as a gap after every name (measured at 320px, three pills took two
 * lines where they fit one), and a space opened on hover shifted the pills after it. The icon says
 * what kind of file it is, which the name's extension says again; the name is what says which. It
 * is `InputGroupButton`'s 24px icon size, the floor 2.5.8 sets, with that button's 44px touch
 * area, centred on the 14px icon; the pill is 28px, the composer's **+**, so the row is one height.
 *
 * *What would reverse it:* an attachment with a preview worth seeing (an image), where AI Elements'
 * `grid` variant, a thumbnail, is the reference.
 */
export const Attachment = (props: AttachmentProps) => {
  const { name, detail, icon, onRemove, translations, className, slot, ...rest } = props;
  const t = { ...ENGLISH, ...translations };
  const pill = (
    <span
      className={cn(
        "group/attachment relative inline-flex min-w-0 max-w-48 items-center gap-1 rounded-md border border-dashed p-px px-2 text-muted-foreground text-xs",
        className,
      )}
      {...rest}
      data-slot={slot ?? "attachment"}
    >
      <span className="relative flex size-3.5 shrink-0 items-center justify-center">
        <span
          className={cn(
            "contents *:size-3.5",
            onRemove && "group-hover/attachment:*:invisible group-has-focus-visible/attachment:*:invisible pointer-coarse:*:invisible",
          )}
        >
          {icon ?? <FileIcon aria-hidden />}
        </span>
        {onRemove && (
          <InputGroupButton
            aria-label={t.remove(name)}
            className="absolute -inset-[5px] size-6 text-foreground opacity-0 hover:bg-transparent focus-visible:opacity-100 group-hover/attachment:opacity-100 pointer-coarse:opacity-100"
            onClick={onRemove}
            size="icon-sm"
            variant="ghost"
          >
            <XIcon />
          </InputGroupButton>
        )}
      </span>
      <span className="truncate leading-[24px]">{name}</span>
    </span>
  );
  if (!detail) return pill;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{pill}</TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  );
};
