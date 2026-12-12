---
"@kanzo-tech/ui": major
---

**Nine parts take Shark's name.** Each was spelled the way Ark spells the part; it is now the name
Shark's registry exports, and its `data-slot` follows. There is no alias, so rename the import:

| Was | Now | `data-slot` now |
| --- | --- | --- |
| `AccordionItemTrigger` | `AccordionTrigger` | `accordion-trigger` |
| `AccordionItemContent` | `AccordionContent` | `accordion-content` |
| `ClipboardValueText` | `ClipboardValue` | `clipboard-value` |
| `FileUploadItemSizeText` | `FileUploadItemSize` | `file-upload-item-size` |
| `NumberInputControl` (and `NumberInputControlProps`) | `NumberInputGroup` (`NumberInputGroupProps`) | `number-input-group` |
| `NumberInputIncrementTrigger` | `NumberInputIncrement` | `number-input-increment` |
| `NumberInputDecrementTrigger` | `NumberInputDecrement` | `number-input-decrement` |
| `PaginationPrevTrigger` | `PaginationPrevious` | `pagination-previous` |
| `PaginationNextTrigger` | `PaginationNext` | `pagination-next` |

Props and behaviour are unchanged. A stylesheet or test that selects the old `data-slot` needs the
new one.
