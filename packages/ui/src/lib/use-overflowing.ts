"use client";

import { useLayoutEffect, useState } from "react";
import type React from "react";

/**
 * True while `node`'s text is cut off by its own box. Measured whenever the box changes, not when
 * the pointer arrives: a tooltip disabled at the moment it is asked to open stays shut.
 */
export function useOverflowing(node: React.RefObject<HTMLElement | null>, content: unknown) {
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const element = node.current;
    if (!element) return;
    const measure = () => setOverflowing(element.scrollWidth > element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [node, content]);

  return overflowing;
}
