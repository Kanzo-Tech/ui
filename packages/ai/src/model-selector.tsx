"use client";

import { ChevronDownIcon, CloudIcon, HardDriveIcon } from "lucide-react";
import { Button, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@kanzo-tech/ui";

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
  /** A connection whose questions leave, by who receives them. */
  sent: (to: string) => string;
}

const ENGLISH: ModelSelectorTranslations = {
  label: "Choose a model",
  local: "Local",
  sent: (to) => `Sent to ${to}`,
};

export interface ModelSelectorProps {
  connections: readonly ModelConnection[];
  /** The picked model's `id`. */
  value: string;
  onValueChange: (id: string) => void;
  translations?: Partial<ModelSelectorTranslations>;
}

/**
 * **The model picker under a composer**, drawn as Claude's and T3 Chat's are: the trigger is the
 * model's name and a chevron, quiet beside the send button, and the menu lists the models under
 * the connection that serves them, each row saying where a question to it goes, *Local* or *Sent
 * to api.anthropic.com*. Whether the data leaves is said on the choice itself, not behind it
 * (#210); on the trigger it is the icon before the name, a drive for local and a cloud for the
 * rest, and the full sentence in its title. The trigger carried a badge, *Local* or *Leaves the
 * browser*, beside the name, and in a docked panel the badge was what stayed when the name gave way,
 * so the trigger named a destination rather than a model (Ángel: "el selector es feo... basate en
 * claude o en t3chat"). It never says local on a guess: the connection carries what the host
 * verified, and an endpoint it could not place is named by its host, as one that leaves.
 *
 * One `MenuRadioGroup` per connection, each labelled by its name, so a screen reader hears the
 * connection with the group; picking in any group picks the one value. Over `Menu`, so it is a menu
 * to assistive technology and keyboard alike.
 *
 * *What would reverse it:* enough models that a menu stops being enough — T3 Chat's own picker is
 * a searchable list, for that.
 */
export function ModelSelector({ connections, value, onValueChange, translations }: ModelSelectorProps) {
  const t = { ...ENGLISH, ...translations };
  const owner = connections.find((c) => c.models.some((m) => m.id === value)) ?? connections[0];
  const picked = owner?.models.find((m) => m.id === value) ?? owner?.models[0];
  return (
    <Menu positioning={{ placement: "top-end" }}>
      <MenuTrigger asChild>
        {/* The name truncates and never goes: the icon before it says where a question goes. */}
        <Button
          aria-label={t.label}
          className="min-w-0 gap-1.5 px-2 font-normal text-muted-foreground hover:text-foreground"
          size="sm"
          title={owner && where(owner, t)}
          variant="ghost"
        >
          <Where local={owner?.local ?? false} />
          <span className="truncate">{picked?.name}</span>
          <ChevronDownIcon aria-hidden className="opacity-60" />
        </Button>
      </MenuTrigger>
      <MenuContent className="w-64">
        {connections.map((connection) => (
          <MenuRadioGroup
            heading={connection.name}
            key={connection.id}
            onValueChange={(details) => onValueChange(details.value)}
            value={picked?.id ?? ""}
          >
            {connection.models.map((model) => (
              <MenuRadioItem disabled={model.disabled} key={model.id} value={model.id}>
                <span className="flex min-w-0 flex-col gap-0.5 py-0.5">
                  <span className="truncate">{model.name}</span>
                  <span className="flex items-center gap-1 text-muted-foreground text-xs [&_svg]:size-3">
                    <Where local={connection.local} />
                    <span className="truncate">{model.description ?? where(connection, t)}</span>
                  </span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        ))}
      </MenuContent>
    </Menu>
  );
}

const Where = ({ local }: { local: boolean }) => (local ? <HardDriveIcon aria-hidden /> : <CloudIcon aria-hidden />);

const where = (connection: ModelConnection, t: ModelSelectorTranslations) => (connection.local ? t.local : t.sent(connection.to));
