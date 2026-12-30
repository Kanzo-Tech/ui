"use client";

import {
  Combobox as ArkCombobox,
  type ComboboxList as ArkComboboxList,
  useComboboxContext as useArkComboboxContext,
} from "@ark-ui/react/combobox";
import { Portal } from "@ark-ui/react/portal";
import { CheckIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";
import type React from "react";
import { tv, type VariantProps } from "tailwind-variants";
import { cn } from "../lib/cn";
import { Button } from "./button";
import type { inputVariants } from "./input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./input-group";

export const useCombobox = useArkComboboxContext;

export const ComboboxContext = ArkCombobox.Context;

export const Combobox: ArkCombobox.RootComponent = (props) => {
  const {
    openOnClick = true,
    lazyMount = true,
    unmountOnExit = true,
    slot,
    ...rest
  } = props;

  return (
    <ArkCombobox.Root
      lazyMount={lazyMount}
      openOnClick={openOnClick}
      unmountOnExit={unmountOnExit}
      {...rest}
      data-slot={slot ?? "combobox"}
    />
  );
};

export const ComboboxControl = (
  props: React.ComponentProps<typeof ArkCombobox.Control>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkCombobox.Control
      className={cn(
        "group/combobox-control",
        "relative flex flex-wrap items-center gap-1",
        className
      )}
      {...rest}
      data-slot={slot ?? "combobox-control"}
    />
  );
};

interface ComboboxInputProps
  extends Omit<React.ComponentProps<typeof ArkCombobox.Input>, "size">,
    VariantProps<typeof inputVariants> {
  /**
   * Whether the control is disabled.
   *
   * @default false
   */
  disabled?: boolean;

  /**
   * Whether to show the clear button.
   *
   * @default false
   */
  showClear?: boolean;
  /**
   * Whether to show the trigger button.
   *
   * @default true
   */
  showTrigger?: boolean;
}

export const ComboboxInput = (props: ComboboxInputProps) => {
  const {
    size = "md",
    showTrigger = true,
    showClear = false,
    className,
    children,
    ...rest
  } = props;

  const { inputValue } = useCombobox();

  return (
    <ComboboxControl data-size={size}>
      <InputGroup className={cn(className)} size={size}>
        {children}
        <ArkCombobox.Input asChild>
          <InputGroupInput {...rest} />
        </ArkCombobox.Input>
        <InputGroupAddon align="inline-end">
          {showTrigger && (
            <ComboboxTrigger>
              <InputGroupButton
                className="group-has-data-[slot=combobox-clear]/input-group:hidden"
                size="icon-sm"
                slot="combobox-trigger"
                variant="ghost"
              >
                <ChevronsUpDownIcon />
              </InputGroupButton>
            </ComboboxTrigger>
          )}
          {showClear && inputValue && (
            <ComboboxClear asChild>
              <InputGroupButton
                size="icon-sm"
                slot="combobox-clear"
                variant="ghost"
              >
                <XIcon />
              </InputGroupButton>
            </ComboboxClear>
          )}
        </InputGroupAddon>
      </InputGroup>
    </ComboboxControl>
  );
};

export const ComboboxTrigger = (
  props: React.ComponentProps<typeof ArkCombobox.Trigger>
) => {
  const { className, children, ...rest } = props;

  return (
    <ArkCombobox.Trigger
      // **No positioning of its own, and the `absolute inset-e-1 inset-y-0` it carried was inert.**
      // Both compositions lay it out already: `Combobox` puts it in an `InputGroupAddon`, and a
      // caller composing by hand drops it into `ComboboxControl`, which is a `flex items-center`
      // row. In the first, the `asChild` collapse merges it with `InputGroupButton`, whose base
      // declares `relative` and wins — so the offsets resolved against nothing and the part was
      // laid out as the flex child it looks like. Keeping a rule that only bites when a later merge
      // stops overriding it is how a component acquires a bug it never had.
      className={cn(className)}
      {...rest}
      asChild
    >
      {children ?? (
        // **`icon-sm`, and it was `size-4`.** Measured 16×16 on `/docs/forms/combobox` — two thirds
        // under the 24px WCAG 2.5.8 floor, and it only ever passed `pressable-floor.test.ts`
        // because that guard grades a target by the last `size-*` it can see in source order. A
        // size token rather than a literal, so it follows the control height with the rest.
        <Button size="icon-sm" slot="combobox-trigger" variant="ghost">
          <ChevronsUpDownIcon />
        </Button>
      )}
    </ArkCombobox.Trigger>
  );
};

export const ComboboxClear = ({
  slot,
  ...rest
}: React.ComponentProps<typeof ArkCombobox.ClearTrigger>) => (
  <ArkCombobox.ClearTrigger {...rest} data-slot={slot ?? "combobox-clear"} />
);

/** Composable combobox input for custom controls (e.g. Tags Input). */
export const ComboboxFieldInput = (
  { slot, ...rest }: React.ComponentProps<typeof ArkCombobox.Input>
) => <ArkCombobox.Input {...rest} data-slot={slot ?? "combobox-field-input"} />;

export const ComboboxPositioner = ({
  slot,
  ...rest
}: React.ComponentProps<typeof ArkCombobox.Positioner>) => (
  <ArkCombobox.Positioner {...rest} data-slot={slot ?? "combobox-positioner"} />
);

export const ComboboxContent = (
  props: React.ComponentProps<typeof ArkCombobox.Content>
) => {
  const { className, children, slot, ...rest } = props;

  return (
    <Portal>
      <ComboboxPositioner>
        <ArkCombobox.Content
          className={cn(
            "relative z-50",
            "max-h-96 min-w-48",
            "origin-(--transform-origin)",
            "p-1",
            "bg-popover",
            "text-popover-foreground",
            "rounded-box border shadow-lg/5",
            "overflow-y-auto",
            "outline-none",
            "data-[state=closed]:animate-out data-[state=open]:animate-in",
            "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
            "data-[state=open]:zoom-in-[98%] data-[state=closed]:zoom-out-[98%]",
            "data-[placement=top]:slide-in-from-bottom-2",
            "data-[placement=bottom]:slide-in-from-top-2",
            "data-[placement=right]:slide-in-from-start-2",
            "data-[placement=left]:slide-in-from-end-2",
            "motion-reduce:animate-none!",
            className
          )}
          {...rest}
          data-slot={slot ?? "combobox-content"}
        >
          {children}
        </ArkCombobox.Content>
      </ComboboxPositioner>
    </Portal>
  );
};

interface ComboboxGroupProps
  extends React.ComponentProps<typeof ArkCombobox.ItemGroup> {
  /**
   * The heading of the group
   */
  heading?: string | React.ReactNode;
}

export const ComboboxGroup = (props: ComboboxGroupProps) => {
  const { heading, children, slot, ...rest } = props;

  return (
    <ArkCombobox.ItemGroup {...rest} data-slot={slot ?? "combobox-group"}>
      {!!heading && <ComboboxGroupLabel>{heading}</ComboboxGroupLabel>}

      {children}
    </ArkCombobox.ItemGroup>
  );
};

export const ComboboxGroupLabel = (
  props: React.ComponentProps<typeof ArkCombobox.ItemGroupLabel>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkCombobox.ItemGroupLabel
      className={cn(
        "px-2 py-1.5 font-semibold text-muted-foreground text-xs",
        className
      )}
      {...rest}
      data-slot={slot ?? "combobox-group-label"}
    />
  );
};

export const comboboxItemVariants = tv({
  base: [
    "relative",
    "py-1.5 ps-2",
    "text-sm",
    "flex w-full items-center gap-2",
    "rounded-box",
    "select-none",
    "cursor-default",
    "outline-hidden",
    "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
    "data-disabled:pointer-events-none data-disabled:opacity-64",
    "[&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0",
  ],
  variants: {
    showIndicator: {
      true: "pe-8",
      false: "pe-2",
    },
    // How a picked row is told apart. `fill`: it takes the active row's fill too — a combobox's
    // one value, where the list opens on it. `mark`: only the active row is filled and a picked
    // row carries its own check — a palette's, as cmdk and shadcn's `Command` draw it, where with
    // several picked a shared fill would hide which row Enter acts on.
    // *What would reverse it:* a combobox of many values, which wants `mark` as well — and then
    // `fill` has no caller left and goes.
    selection: {
      fill: "data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground",
      mark: "",
    },
  },
  defaultVariants: {
    showIndicator: true,
    selection: "fill",
  },
});

interface ComboboxItemProps
  extends React.ComponentProps<typeof ArkCombobox.Item>,
    VariantProps<typeof comboboxItemVariants> {}

export const ComboboxItem = (props: ComboboxItemProps) => {
  const { showIndicator = true, className, children, slot, ...rest } = props;

  return (
    <ArkCombobox.Item
      className={cn(comboboxItemVariants({ showIndicator }), className)}
      persistFocus
      {...rest}
      data-slot={slot ?? "combobox-item"}
    >
      {children}

      {showIndicator ? (
        <span className="absolute inset-e-2 flex size-3.5 items-center justify-center">
          <ArkCombobox.ItemIndicator data-slot="combobox-item-indicator">
            <CheckIcon />
          </ArkCombobox.ItemIndicator>
        </span>
      ) : null}
    </ArkCombobox.Item>
  );
};

export const ComboboxEmpty = (
  props: React.ComponentProps<typeof ArkCombobox.Empty>
) => {
  const { className, children, slot, ...rest } = props;

  return (
    <ArkCombobox.Empty
      className={cn(
        "px-2 py-1.5",
        "text-center text-muted-foreground text-sm",
        className
      )}
      {...rest}
      data-slot={slot ?? "combobox-empty"}
    >
      {children || "No results found."}
    </ArkCombobox.Empty>
  );
};

export const ComboboxList = (
  props: React.ComponentProps<typeof ArkComboboxList>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkCombobox.List
      className={cn("flex flex-col", className)}
      {...rest}
      data-slot={slot ?? "combobox-list"}
    />
  );
};
