---
"@kanzo-tech/analytics": patch
---

A timeline's window now holds the bars it covers and nothing past the last. The filter, every step of play, the chip and the readout agree: brushing the bars 2013 to 2016 filters 2013 to 2016 and reads `2013 – 2016`, and play ends there. Before, the chip read `2013.0 – 2017.0` and play's last step took in 2017. A year is binned in whole years at least, and a date window ends on the last day it covers. The window stays the same when the chart is redrawn (a resize, a theme change) or mounted again.
