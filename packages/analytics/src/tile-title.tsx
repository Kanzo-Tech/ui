"use client";

import { cn, Editable, EditableArea, EditableInput, EditablePreview, Input } from "@kanzo-tech/ui";
import type { Tile } from "./dashboard-spec.js";
import { tileTitle } from "./tile-kinds.js";
import { TruncatedText } from "./truncated-text.js";

/**
 * A tile's title, renamed where it is read: kanzo-ui's `Editable`, as every name edited in place is,
 * and not a field of the tile editor's. Given no `onChange` — a read-only dashboard — it is the
 * title as text.
 *
 * A tile with no title of its own is drawn under the one its kind gives it, and that is the value
 * the field opens with, so there is always something to press and the title looks as it always has.
 * Emptied, or left as that one, the tile keeps no title of its own and follows its fields again. The title is committed on
 * Enter or blur, not on each key, because every change the host saves is the whole dashboard;
 * Escape puts back what was there. The tile moves by its editor's position, not by a drag, so a
 * press on the title has nothing else to mean.
 *
 * What would reverse it: a tile that is dragged by its header. Then a press on the title would have
 * two meanings, and the rename would go back to the editor, or behind the pencil.
 */
export function TileTitle<T extends Tile>({
  tile,
  onChange,
  className,
}: {
  tile: T;
  onChange?: (tile: T) => void;
  className?: string;
}) {
  if (!onChange) return <TruncatedText className={className}>{tileTitle(tile)}</TruncatedText>;
  const drawn = tileTitle({ ...tile, title: undefined } as T);
  return (
    <Editable
      className="-my-1 -ms-2.5 w-auto"
      // Remounted by the title, so a rename made elsewhere — the editor's draft — is the one shown.
      defaultValue={tile.title ?? drawn}
      key={tile.title ?? drawn}
      onValueCommit={({ value }) => {
        const typed = value.trim();
        const title = typed === "" || typed === drawn ? undefined : typed;
        if (title !== tile.title) onChange({ ...tile, title });
      }}
      placeholder={drawn}
      translations={{ input: "Title", edit: "Rename", submit: "Save", cancel: "Cancel" }}
    >
      <EditableArea>
        <EditableInput asChild>
          <Input autoComplete="off" size="sm" spellCheck={false} />
        </EditableInput>
        <EditablePreview className={cn("font-medium", className)} size="sm" variant="ghost" />
      </EditableArea>
    </Editable>
  );
}
