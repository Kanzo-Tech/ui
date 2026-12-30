"use client";

import { Attachment, PromptInput, PromptInputHeader, PromptInputSubmit, PromptInputTextarea, PromptInputToolbar } from "@kanzo-tech/ai";
import { InputGroupButton, Menu, MenuCheckboxItem, MenuContent, MenuGroup, MenuTrigger } from "@kanzo-tech/ui";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

// The host's connections and the files each one holds.
const CONNECTIONS = [
  { id: "warehouse", name: "Warehouse", files: ["contracts.parquet", "regions.parquet", "awards.parquet"] },
  { id: "drive", name: "Shared drive", files: ["guild-roster.csv", "notices.csv"] },
];

export default function Example() {
  const [chosen, setChosen] = useState<string[]>(["warehouse/contracts.parquet", "warehouse/regions.parquet"]);
  const [draft, setDraft] = useState("");

  // Every file, for `@` to name.
  const mentions = CONNECTIONS.flatMap((c) => c.files.map((file) => ({ value: `${c.id}/${file}`, label: file })));
  const toggle = (id: string, on: boolean) => setChosen((all) => (on ? [...all.filter((f) => f !== id), id] : all.filter((f) => f !== id)));
  const nameOf = (id: string) => CONNECTIONS.find((c) => id.startsWith(`${c.id}/`))?.name ?? "";

  return (
    <PromptInput className="max-w-xl" onSubmit={(event) => event.preventDefault()}>
      <PromptInputHeader>
        <Menu closeOnSelect={false} positioning={{ placement: "top-start" }}>
          <MenuTrigger asChild>
            <InputGroupButton aria-label="Add files" size="icon-sm" variant="ghost">
              <PlusIcon />
            </InputGroupButton>
          </MenuTrigger>
          <MenuContent className="w-52">
            {CONNECTIONS.map((connection) => (
              <MenuGroup heading={connection.name} key={connection.id}>
                {connection.files.map((file) => (
                  <MenuCheckboxItem
                    checked={chosen.includes(`${connection.id}/${file}`)}
                    key={file}
                    onCheckedChange={(on) => toggle(`${connection.id}/${file}`, on)}
                    value={`${connection.id}/${file}`}
                  >
                    {file}
                  </MenuCheckboxItem>
                ))}
              </MenuGroup>
            ))}
          </MenuContent>
        </Menu>
        {chosen.map((id) => (
          <Attachment detail={`${nameOf(id)} · ${id.split("/").pop()}`} key={id} name={id.split("/").pop() ?? id} onRemove={() => toggle(id, false)} />
        ))}
      </PromptInputHeader>
      <PromptInputTextarea
        mentions={mentions}
        onChange={(event) => setDraft(event.target.value)}
        onMention={(value, text) => {
          toggle(value, true);
          setDraft(text);
        }}
        placeholder="Ask about these files… @ names one"
        value={draft}
      />
      <PromptInputToolbar>
        <PromptInputSubmit disabled={!draft.trim()} />
      </PromptInputToolbar>
    </PromptInput>
  );
}
