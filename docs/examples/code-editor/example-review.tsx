"use client";

import { useMemo, useState } from "react";
import { json } from "@codemirror/lang-json";
import { unifiedMergeView } from "@codemirror/merge";
import { FEATURED } from "@/example/quests";
import { CodeEditor, mergeControls } from "@kanzo-tech/ui/editor";

const BEFORE = JSON.stringify(FEATURED.overdue, null, 2);
// The change under review: what an assistant, or a colleague, proposes.
const AFTER = BEFORE.replace(/"grade": \d+/, '"grade": 4').replace(/\n}$/, ',\n  "reviewed": true\n}');

export default function Example() {
  const [value, setValue] = useState(AFTER);
  // Once: the original is the merge view's state from then on, and Accept and Reject move it.
  const extensions = useMemo(() => [json(), unifiedMergeView({ original: BEFORE, mergeControls: mergeControls(), gutter: true })], []);

  return (
    <div className="w-full">
      <CodeEditor extensions={extensions} lineNumbers maxHeight="24rem" minHeight="4rem" onChange={setValue} value={value} />
    </div>
  );
}
