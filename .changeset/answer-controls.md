---
"@kanzo-tech/ai": patch
"@kanzo-tech/analytics": patch
---

A table or chart in a chat answer no longer offers download or fullscreen: `MessageMarkdown` keeps Streamdown's copy button only, drawn with lucide's icons. A table tile on a page where nothing follows a filter (`MosaicProvider crossfilter={false}`, as under an Ask answer) no longer offers "Filter the whole dashboard" or a download. Those stay on the dashboard. `AnswerCard`'s buttons use the funnel and the column chart. `Chat` draws an answer's parts in the order the model wrote them, so a chart sits between the sentences that introduce it and those that follow.
