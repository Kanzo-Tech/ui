---
"@kanzo-tech/ui": major
---

**`ImageCropper` is removed**, with its parts (`ImageCropperImage`, `ImageCropperSelection`,
`ImageCropperHandle`, `ImageCropperGrid`) and `useImageCropper`. Nothing in the Kanzo products used
it. A host that crops an image uses Ark UI's `ImageCropper` from `@ark-ui/react/image-cropper`
directly, which these parts wrapped.
