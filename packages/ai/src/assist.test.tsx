import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Field,
  FieldLabel,
  Input,
  TagsInput,
  TagsInputContext,
  TagsInputControl,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemPreview,
  TagsInputItemText,
  Textarea,
} from "@kanzo-tech/ui";
import { Assist, AssistProvider } from "./assist.js";
import type { AssistEvent } from "./engine.js";
import { scriptedModel } from "./testing.js";

const mark = () => screen.getByRole("button", { name: /AI assist|Accept suggestion|Suggest different values|Undo AI suggestion/ });

const value = () => screen.getByTestId("value").textContent;

function Title(props: {
  model: ReturnType<typeof scriptedModel>;
  onEvent?: (e: AssistEvent) => void;
  includeText?: boolean;
  type?: string;
  autoComplete?: string;
  initial?: string;
}) {
  const [value, setValue] = useState(props.initial ?? "Bog-hounds took the herd dog");
  return (
    <AssistProvider includeText={props.includeText} model={props.model} onEvent={props.onEvent}>
      <Field>
        <FieldLabel>Title</FieldLabel>
        <Assist onValueChange={setValue} value={value}>
          <Input autoComplete={props.autoComplete} type={props.type} />
        </Assist>
      </Field>
      <output data-testid="value">{value}</output>
    </AssistProvider>
  );
}

const CANDIDATES = {
  object: {
    elements: [
      { text: "Bog-hounds on the causeway", rationale: "Names the place." },
      { text: "Herd dog taken at the ford", rationale: "Leads with the loss." },
    ],
  },
};

describe("Assist on an Input — whole values, as chips", () => {
  it("offers candidates under the field from the ✨, and a chip replaces the value", async () => {
    const model = scriptedModel({ turns: [{ reply: CANDIDATES }] });
    const onEvent = vi.fn();
    render(<Title model={model} onEvent={onEvent} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("textbox", { name: "Title" }));
    await user.click(mark());
    const chip = await screen.findByRole("button", { name: "Herd dog taken at the ford" });
    // The rationale is the chip's description, not a `title` the browser draws on its own.
    expect(chip.getAttribute("title")).toBeNull();
    expect(document.getElementById(chip.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Leads with the loss.");

    await user.click(chip);
    expect(value()).toBe("Herd dog taken at the ford");
    expect(onEvent.mock.calls.map(([e]) => e.kind)).toEqual(["shown", "shown", "accepted"]);
  });

  it("reports what happened to a field, never the text, unless the provider opts in", async () => {
    const run = async (includeText: boolean) => {
      const onEvent = vi.fn();
      const { unmount } = render(<Title includeText={includeText} model={scriptedModel({ turns: [{ reply: CANDIDATES }] })} onEvent={onEvent} />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("textbox", { name: "Title" }));
      await user.click(mark());
      await user.click(await screen.findByRole("button", { name: "Herd dog taken at the ford" }));
      unmount();
      return onEvent.mock.calls.map(([e]) => e as AssistEvent);
    };
    const quiet = await run(false);
    expect(quiet.map((e) => e.kind)).toEqual(["shown", "shown", "accepted"]);
    expect(quiet.every((e) => e.field === "Title" && !("proposal" in e))).toBe(true);
    const loud = await run(true);
    expect(loud.at(-1)?.proposal?.value).toBe("Herd dog taken at the ford");
  });

  it.each([
    ["a password input", { type: "password" }],
    ["a card number", { autoComplete: "cc-number" }],
    ["a one-time code", { autoComplete: "one-time-code" }],
    ["a new password", { autoComplete: "new-password" }],
    ["a current password", { autoComplete: "section-a current-password" }],
  ])("offers nothing on %s, and reads none of it", async (_, props) => {
    const model = scriptedModel({ turns: [{ reply: CANDIDATES }] });
    const { container } = render(<Title {...props} initial="hunter2" model={model} />);
    expect(container.querySelector("[data-slot=assist-mark]")).toBeNull();
    const user = userEvent.setup();
    await user.click(container.querySelector("input")!);
    await user.keyboard("x");
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("drops a chip with its ✕, as a rejection", async () => {
    const model = scriptedModel({ turns: [{ reply: CANDIDATES }] });
    const onEvent = vi.fn();
    render(<Title model={model} onEvent={onEvent} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox"));
    await user.click(mark());
    await user.click(await screen.findByRole("button", { name: "Dismiss Bog-hounds on the causeway" }));
    expect(screen.queryByRole("button", { name: "Bog-hounds on the causeway" })).toBeNull();
    expect(onEvent.mock.calls.at(-1)?.[0].kind).toBe("rejected");
  });

  it("asks for structured output, never prose to parse", async () => {
    const model = scriptedModel({ turns: [{ reply: CANDIDATES }] });
    render(<Title model={model} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox"));
    await user.click(mark());
    await screen.findByRole("button", { name: "Herd dog taken at the ford" });
    expect(model.doGenerateCalls[0]?.responseFormat?.type).toBe("json");
  });
});

function Tags(props: { model: ReturnType<typeof scriptedModel> }) {
  const [tags, setTags] = useState(["livestock"]);
  return (
    <AssistProvider model={props.model}>
      <Assist onValueChange={setTags} value={tags}>
        <TagsInput>
          <TagsInputControl>
            <TagsInputContext>
              {(api) =>
                api.value.map((v, i) => (
                  <TagsInputItem index={i} key={v} value={v}>
                    <TagsInputItemPreview>
                      <TagsInputItemText>{v}</TagsInputItemText>
                    </TagsInputItemPreview>
                  </TagsInputItem>
                ))
              }
            </TagsInputContext>
            <TagsInputInput aria-label="Tags" />
          </TagsInputControl>
        </TagsInput>
      </Assist>
      <output data-testid="value">{tags.join(",")}</output>
    </AssistProvider>
  );
}

describe("Assist on a TagsInput — values to add", () => {
  it("adds a chip's value to the list, and never offers one already there", async () => {
    const model = scriptedModel({
      turns: [
        {
          reply: {
            object: {
              elements: [
                { text: "Livestock", rationale: "dup" },
                { text: "night-work", rationale: "Both sightings were at dusk." },
              ],
            },
          },
        },
      ],
    });
    render(<Tags model={model} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox", { name: "Tags" }));
    await user.click(mark());
    await user.click(await screen.findByRole("button", { name: "night-work" }));
    expect(value()).toBe("livestock,night-work");
    expect(screen.queryByRole("button", { name: "Livestock" })).toBeNull();
  });
});

describe("Assist on a Textarea — whole values too", () => {
  it("offers candidates under it, and puts the old value back from the ✨ right after one was taken", async () => {
    // One candidate, so taking it empties the strip and the ✨ turns to putting the old value back.
    const one = { object: { elements: [CANDIDATES.object.elements[1]] } };
    const model = scriptedModel({ turns: [{ reply: one }] });
    function Notice() {
      const [value, setValue] = useState("Three hounds seen");
      return (
        <AssistProvider model={model}>
          <Field>
            <FieldLabel>Notice</FieldLabel>
            <Assist onValueChange={setValue} value={value}>
              <Textarea />
            </Assist>
          </Field>
          <output data-testid="value">{value}</output>
        </AssistProvider>
      );
    }
    render(<Notice />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox", { name: "Notice" }));
    await user.click(mark());
    await user.click(await screen.findByRole("button", { name: "Herd dog taken at the ford" }));
    expect(value()).toBe("Herd dog taken at the ford");
    await user.click(screen.getByRole("button", { name: "Undo AI suggestion" }));
    expect(value()).toBe("Three hounds seen");
  });
});
