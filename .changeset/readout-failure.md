---
"@kanzo-tech/analytics": minor
---

`FilterBar`'s readout says *Could not be counted* when its count fails, instead of staying on
*Counting…*, and the failure reaches `MosaicProvider`'s `onFailure`. It carries `data-failed`.
`FilterBarTranslations` gains `failed` for the words.
