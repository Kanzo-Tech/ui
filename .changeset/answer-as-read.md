---
"@kanzo-tech/ai": minor
"@kanzo-tech/analytics": minor
---

An Ask answer's card now stays as it was read: it draws the page's filter as it was when the answer landed, so its chart and the sentence above it always tell the same story, and removing a filter afterwards no longer changes the chart under an old sentence. The card draws no pick on its bars and no grey whole behind them, and an answer with no rows draws no chart; under a filter its sentence reads "Nothing matches the page's filter." (`AskChatTranslations`' `hidden`, which now covers that case too).

`askOffers` spreads its questions across vertex types — one per type while there are types with something to ask, a category already offered at the back — instead of several ways into the largest type.

In `@kanzo-tech/analytics`, a chart on a page that does not crossfilter (`MosaicProvider crossfilter={false}`) no longer draws the whole relation in grey behind its bars, and a count's axis writes ticks from a thousand up in compact form ("10K") so a narrow card's labels no longer run together.

An answer read with no filter on the page says so ("Read with no filter on the page."), so a filter put on afterwards leaves no doubt what it shows. Under a filter, `askOffers` offers only questions about a filtered type: another type's count would be of what the filtered rows reach, which its words do not say. In `@kanzo-tech/analytics`, a tile's title wraps and reads whole instead of being cut with an ellipsis, and a bar chart's value axis draws at most a few ticks so they fit a narrow card.
