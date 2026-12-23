import {
  FileUpload as ArkFileUpload,
  useFileUploadContext,
} from "@ark-ui/react/file-upload";
import type React from "react";
import { cn } from "../lib/cn";
import { Button, type ButtonProps } from "./button";
import { FieldLabel } from "./field";

export const useFileUpload = useFileUploadContext;

export const FileUpload = (
  props: React.ComponentProps<typeof ArkFileUpload.Root>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.Root
      className={cn(
        "flex flex-col gap-2",
        "data-invalid:text-destructive dark:data-invalid:text-destructive-foreground",
        className
      )}
      {...rest}
      data-slot={slot ?? "file-upload"}
    />
  );
};

export const FileUploadRootProvider = (
  props: React.ComponentProps<typeof ArkFileUpload.RootProvider>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.RootProvider
      className={cn(
        "flex flex-col gap-2",
        "data-invalid:text-destructive dark:data-invalid:text-destructive-foreground",
        className
      )}
      {...rest}
      data-slot={slot ?? "file-upload-root-provider"}
    />
  );
};

export const FileUploadLabel = (
  { slot, ...rest }: React.ComponentProps<typeof ArkFileUpload.Label>
) => (
  <FieldLabel asChild>
    <ArkFileUpload.Label {...rest} data-slot={slot ?? "file-upload-label"} />
  </FieldLabel>
);

export interface FileUploadDropzoneProps
  extends React.ComponentProps<typeof ArkFileUpload.Dropzone> {
  /**
   * `prompt` is the target and nothing else: a centred invitation that a click opens the picker
   * from. `region` is a panel that also takes a drop — a list of what is already there, say — so
   * it lays its children out as a panel does (stretched, from the start, in the page's ink), keeps
   * the dashed edge that says files land here, and does not light up under the pointer, which over
   * a list would read as the whole list being one button. Give it `disableClick` and a
   * `FileUploadTrigger` inside: a click in a region belongs to what it holds. It still marks the
   * drag. Shark has no region; its `data-cover` overlay cannot be one, because an overlay that
   * takes the drop also takes the clicks meant for the list beneath it.
   *
   * @default "prompt"
   */
  variant?: "prompt" | "region";
}

export const FileUploadDropzone = (props: FileUploadDropzoneProps) => {
  const { variant = "prompt", className, slot, ...rest } = props;

  return (
    <ArkFileUpload.Dropzone
      className={cn(
        "flex flex-col gap-2",
        "rounded-lg border border-input border-dashed shadow-xs/5",
        "bg-field",
        "text-sm",
        "transition-[color,box-shadow,border-color,background-color]",
        variant === "prompt" && [
          "items-center justify-center px-6 py-8 text-center",
          "cursor-pointer text-muted-foreground",
          "hover:border-ring hover:bg-accent hover:text-accent-foreground",
        ],
        variant === "region" && "items-stretch justify-start p-3 text-start text-foreground",
        "outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring",
        "data-dragging:border-primary data-dragging:bg-accent data-dragging:text-accent-foreground",
        "data-disabled:pointer-events-none data-disabled:opacity-64",
        "data-invalid:border-destructive data-invalid:text-destructive-foreground data-invalid:ring-[3px] data-invalid:ring-destructive/24",
        "dark:data-invalid:text-destructive-foreground",
        "motion-reduce:transition-none!",
        className
      )}
      data-variant={variant}
      {...rest}
      data-slot={slot ?? "file-upload-dropzone"}
    />
  );
};

export const FileUploadTrigger = (
  props: React.ComponentProps<typeof ArkFileUpload.Trigger> &
    Pick<ButtonProps, "variant" | "size">
) => {
  const { children, variant = "outline", size, slot, ...rest } = props;

  return (
    <ArkFileUpload.Trigger asChild>
      <Button
        size={size}
        variant={variant}
        {...rest}
        slot={slot ?? "file-upload-trigger"}
      >
        {children}
      </Button>
    </ArkFileUpload.Trigger>
  );
};

export const FileUploadItemGroup = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemGroup>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemGroup
      className={cn("flex w-full flex-col gap-2", className)}
      {...rest}
      data-slot={slot ?? "file-upload-item-group"}
    />
  );
};

export const FileUploadItem = (
  props: React.ComponentProps<typeof ArkFileUpload.Item>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.Item
      className={cn(
        "flex items-center gap-3",
        "px-3 py-2 text-sm",
        "rounded-lg border border-input shadow-xs/5",
        "bg-field",
        "data-disabled:opacity-64",
        className
      )}
      {...rest}
      data-slot={slot ?? "file-upload-item"}
    />
  );
};

export const FileUploadItemPreview = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemPreview>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemPreview
      className={cn(
        "flex size-9 shrink-0 items-center justify-center overflow-hidden",
        "rounded-md border border-input",
        "bg-muted text-muted-foreground",
        "[&_svg:not([class*='size-'])]:size-4",
        "[&_img]:size-full [&_img]:object-cover",
        className
      )}
      {...rest}
      data-slot={slot ?? "file-upload-item-preview"}
    />
  );
};

export const FileUploadItemPreviewImage = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemPreviewImage>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemPreviewImage
      className={cn("size-full object-cover", className)}
      {...rest}
      data-slot={slot ?? "file-upload-item-preview-image"}
    />
  );
};

export const FileUploadItemName = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemName>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemName
      className={cn(
        "min-w-0 truncate font-medium text-foreground text-sm",
        className
      )}
      {...rest}
      data-slot={slot ?? "file-upload-item-name"}
    />
  );
};

export const FileUploadItemSize = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemSizeText>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemSizeText
      className={cn("text-muted-foreground text-xs", className)}
      {...rest}
      data-slot={slot ?? "file-upload-item-size"}
    />
  );
};

export const FileUploadItemDeleteTrigger = (
  props: React.ComponentProps<typeof ArkFileUpload.ItemDeleteTrigger>
) => {
  const { children, slot, ...rest } = props;

  return (
    <ArkFileUpload.ItemDeleteTrigger asChild>
      <Button
        className="ms-auto"
        size="icon-sm"
        variant="ghost"
        {...rest}
        slot={slot ?? "file-upload-item-delete-trigger"}
      >
        {children}
      </Button>
    </ArkFileUpload.ItemDeleteTrigger>
  );
};

export const FileUploadClearTrigger = (
  props: React.ComponentProps<typeof ArkFileUpload.ClearTrigger> &
    Pick<ButtonProps, "variant" | "size">
) => {
  const { children, variant = "ghost", size = "sm", slot, ...rest } = props;

  // The slot goes on the `Button`, not on the trigger: under `asChild` the child writes its own
  // last and a `data-slot` here would never reach the document.
  return (
    <ArkFileUpload.ClearTrigger asChild>
      <Button
        {...rest}
        size={size}
        slot={slot ?? "file-upload-clear-trigger"}
        variant={variant}
      >
        {children}
      </Button>
    </ArkFileUpload.ClearTrigger>
  );
};

export const FileUploadHiddenInput = (
  { slot, ...rest }: React.ComponentProps<typeof ArkFileUpload.HiddenInput>
) => <ArkFileUpload.HiddenInput {...rest} data-slot={slot ?? "file-upload-hidden-input"} />;
