---
"@kanzo-tech/graph": minor
---

`GraphRoot` takes `aspectRatio`, Observable Plot's option: one unit of `x` is drawn as long as `aspectRatio` units of `y`. The default, 1, is how bound positions were drawn before, so a map does not change. `aspectRatio={null}` frees the two scales, so `x` and `y` bound to columns in unrelated units (a year across, a ratio up) fill the canvas at its proportions instead of a strip of it.
