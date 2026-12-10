"use client";

import { useRef } from "react";
import type React from "react";
import { cn } from "../lib/cn.js";
import { useOverflowing } from "../lib/use-overflowing.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "../simples/tooltip.js";

/**
 * One line of a tile, ellipsised where its box ends and shown whole in a tooltip once it is cut,
 * on pointer and on keyboard focus. It takes focus only while it is cut, so a line that fits adds
 * no tab stop.
 */
export function TruncatedText({ children, className }: { children: React.ReactNode; className?: string }) {
  const text = useRef<HTMLSpanElement>(null);
  const cut = useOverflowing(text, children);

  return (
    <Tooltip disabled={!cut}>
      <TooltipTrigger asChild slot="truncated-text">
        <span className={cn("block min-w-0 truncate", className)} ref={text} tabIndex={cut ? 0 : undefined}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm break-words">{children}</TooltipContent>
    </Tooltip>
  );
}
