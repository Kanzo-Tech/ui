"use client";

import { useRef } from "react";
import type React from "react";
import { cn, Tooltip, TooltipContent, TooltipTrigger } from "@kanzo-tech/ui";
import { useOverflowing } from "./use-overflowing.js";

/**
 * One line of a tile, ellipsised where its box ends and shown whole in a tooltip once it is cut,
 * on pointer and on keyboard focus. It takes focus only while it is cut, so a line that fits adds
 * no tab stop.
 */
export function TruncatedText({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const text = useRef<HTMLSpanElement>(null);
  const cut = useOverflowing(text, children);

  return (
    <Tooltip disabled={!cut}>
      <TooltipTrigger asChild slot="truncated-text">
        <span className={cn("block min-w-0 truncate", className)} ref={text} style={style} tabIndex={cut ? 0 : undefined}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm break-words">{children}</TooltipContent>
    </Tooltip>
  );
}
