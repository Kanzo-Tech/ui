"use client";

import { AssistProvider } from "@kanzo-tech/ai";
import { AssistEditor } from "@kanzo-tech/ai/editor";
import { useState } from "react";
import { scriptedModel } from "@kanzo-tech/ai/testing";
import { PACE } from "@/lib/model-call";

// Stands in for the host's model.
const model = scriptedModel({
  turns: [{ reply: { text: " — the ground is standing water from the ford to the lane." } }],
  pace: PACE,
});

export default function Example() {
  const [notice, setNotice] = useState("Three hounds seen at the ford, in threes as they go");

  return (
    <AssistProvider context="A notice board for a village hall, read by adventurers." model={model}>
      <AssistEditor
        className="w-full max-w-md"
        description="What the party is walking into, in the hall's own words."
        label="Notice"
        minHeight="6rem"
        onValueChange={setNotice}
        placeholder="What the party is walking into…"
        value={notice}
      />
    </AssistProvider>
  );
}
