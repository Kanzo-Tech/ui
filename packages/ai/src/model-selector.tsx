"use client";

import { ChevronDownIcon } from "lucide-react";
import { Badge, Button, Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@kanzo-tech/ui";

/** One model a connection serves. `id` is unique across every connection the selector holds. */
export interface ModelOption {
  readonly id: string;
  readonly name: string;
  /** Offered but not pickable — a model nobody has set up. `description` says why. */
  readonly disabled?: boolean;
  readonly description?: string;
}

/**
 * One endpoint the host's server reaches, and the models it serves. Where a question to it goes is
 * the host's to say, and only what it verified: `local` when the endpoint is on the host's own
 * network (keasy's server resolves the name and finds a loopback or private address); otherwise
 * `to`, who receives it — the provider, or the host's name when there is no provider to name.
 */
export interface ModelConnection {
  readonly id: string;
  /** *Ollama*, *Anthropic*. */
  readonly name: string;
  readonly local: boolean;
  /** Who receives a question when it is not local: *Anthropic*, *llm.example.org*. */
  readonly to: string;
  readonly models: readonly ModelOption[];
}

/** Every word `ModelSelector` draws. English by default. */
export interface ModelSelectorTranslations {
  /** The trigger's accessible name. */
  label: string;
  local: string;
  /** The row's badge when a question to it leaves. */
  cloud: string;
  /** A connection whose questions leave, by who receives them: the row's and the trigger's title. */
  sent: (to: string) => string;
  /** The menu's last item, when the host gives `onManage`. */
  manage: string;
}

const ENGLISH: ModelSelectorTranslations = {
  label: "Choose a model",
  local: "Local",
  cloud: "Cloud",
  sent: (to) => `Sent to ${to}`,
  manage: "Manage models…",
};

export interface ModelSelectorProps {
  connections: readonly ModelConnection[];
  /** The picked model's `id`. */
  value: string;
  onValueChange: (id: string) => void;
  /** Where the models are set up — keasy's Settings › Models, for an admin. Absent, the menu has no such item. */
  onManage?: () => void;
  translations?: Partial<ModelSelectorTranslations>;
}

/**
 * **The model picker under a composer, drawn as Claude's is**: the trigger is the model's name and a
 * chevron, nothing else; the menu is one list, a line per model — its name and a *Local* or *Cloud*
 * badge — and, when the host gives `onManage`, *Manage models…* after a rule. Whether the data
 * leaves is said on the choice itself (#210) in one word a glance takes in; who receives it, *Sent
 * to api.anthropic.com*, is the row's and the trigger's title. The connection's name is drawn only
 * where it tells two rows apart — the same model served by two connections — because a name that
 * repeats on every row is the credential's, not the model's. Ángel chose Claude's layout from three
 * drawn side by side (2026-12-30), over T3 Chat's searchable list and over a pill with a coloured
 * dot under connection headings, then traded the second line, *Claude · Sent to …*, for the badge.
 * It never says local on a guess: the connection carries what the host verified, and an endpoint it
 * could not place is named by its host, as one that leaves.
 *
 * One `MenuRadioGroup`, so picking any row picks the one value. Over `Menu`, so it is a menu to
 * assistive technology and keyboard alike.
 *
 * *What would reverse it:* enough models that a menu stops being enough — T3 Chat's searchable
 * list, the option Ángel passed over, is the answer then; or hosts whose connections are told
 * apart by name more than by where they send, and the second line comes back.
 */
export function ModelSelector({ connections, value, onValueChange, onManage, translations }: ModelSelectorProps) {
  const t = { ...ENGLISH, ...translations };
  const owner = connections.find((c) => c.models.some((m) => m.id === value)) ?? connections[0];
  const picked = owner?.models.find((m) => m.id === value) ?? owner?.models[0];
  const names = connections.flatMap((c) => c.models.map((m) => m.name));
  const shared = (name: string) => names.indexOf(name) !== names.lastIndexOf(name);
  return (
    <Menu positioning={{ placement: "top-end" }}>
      <MenuTrigger asChild>
        <Button aria-label={t.label} className="min-w-0 gap-1 px-2 font-normal" size="sm" title={owner && where(owner, t)} variant="ghost">
          <span className="truncate">{picked?.name}</span>
          <ChevronDownIcon aria-hidden className="opacity-60" />
        </Button>
      </MenuTrigger>
      <MenuContent className="w-72">
        <MenuRadioGroup onValueChange={(details) => onValueChange(details.value)} value={picked?.id ?? ""}>
          {connections.flatMap((connection) =>
            connection.models.map((model) => (
              <MenuRadioItem disabled={model.disabled} key={model.id} title={where(connection, t)} value={model.id}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{model.name}</span>
                    {shared(model.name) && <span className="truncate text-muted-foreground text-xs">{connection.name}</span>}
                    <Badge className="ms-auto shrink-0" size="sm" variant="outline">
                      {connection.local ? t.local : t.cloud}
                    </Badge>
                  </span>
                  {model.description && <span className="text-muted-foreground text-xs">{model.description}</span>}
                </span>
              </MenuRadioItem>
            )),
          )}
        </MenuRadioGroup>
        {onManage && (
          <>
            <MenuSeparator />
            <MenuItem onSelect={onManage} value="manage">
              <span className="text-muted-foreground">{t.manage}</span>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}

const where = (connection: ModelConnection, t: ModelSelectorTranslations) => (connection.local ? t.local : t.sent(connection.to));
