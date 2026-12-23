"use client";

import {
  FileUpload,
  FileUploadDropzone,
  FileUploadHiddenInput,
  FileUploadItem,
  FileUploadItemGroup,
  FileUploadItemName,
  FileUploadTrigger,
  useFileUpload,
} from "@kanzo-tech/ui";

function Files() {
  const { acceptedFiles } = useFileUpload();
  return acceptedFiles.length ? (
    <FileUploadItemGroup>
      {acceptedFiles.map((file) => (
        <FileUploadItem file={file} key={file.name}>
          <FileUploadItemName />
        </FileUploadItem>
      ))}
    </FileUploadItemGroup>
  ) : (
    <p className="text-muted-foreground">No sketches filed yet.</p>
  );
}

/** The archive's sketches: what is filed, and dropping more onto it files them too. */
export default function Example() {
  return (
    <FileUpload className="w-full max-w-md" maxFiles={10}>
      <FileUploadDropzone disableClick variant="region">
        <Files />
        <p className="text-muted-foreground text-xs">
          Drop sketches here, or{" "}
          <FileUploadTrigger className="h-auto p-0 text-xs" size="sm" variant="link">
            browse
          </FileUploadTrigger>
        </p>
      </FileUploadDropzone>
      <FileUploadHiddenInput />
    </FileUpload>
  );
}
