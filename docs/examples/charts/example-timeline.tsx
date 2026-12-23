"use client";

import { ChartTimeline, FilterBar } from "@kanzo-tech/analytics";
import { MosaicDemo } from "./mosaic-demo";

// A timeline over an integer column, the hour of each sighting, with the page's filter bar above it:
// its window is a chip there, and either one clears the other. Brush a range, play it, press beside
// it or double-click to let it go; a window over every bar filters nothing and is cleared.

export default function Example() {
  return (
    <MosaicDemo>
      <div className="flex w-full max-w-xl flex-col gap-2">
        <FilterBar />
        <ChartTimeline field="hour" relation="sightings" title="Sightings by hour" />
      </div>
    </MosaicDemo>
  );
}
