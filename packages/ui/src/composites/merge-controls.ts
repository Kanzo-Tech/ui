import { buttonVariants } from "../simples/button";

/**
 * **Accept and Reject on a change under review**, as kanzo-ui's buttons — for `@codemirror/merge`'s
 * `unifiedMergeView({ original, mergeControls: mergeControls() })`, the diff CodeMirror draws in the
 * editor itself. The diff, the chunks and what Accept and Reject do are all `@codemirror/merge`'s;
 * this is only the two buttons it asks a function for, drawn with `buttonVariants` instead of its
 * own green and red, and `CodeEditor`'s theme paints the diff in the theme's tokens.
 *
 * Why a function and not a theme override of its buttons: the package draws them with its own
 * colours and `border: none` on a selector that outranks a class, and offers this function for
 * exactly that. It keeps `@codemirror/merge` out of `/editor`'s dependencies: the caller who reviews
 * a change installs it. *What would reverse it:* `@codemirror/merge` drawing its controls from the
 * editor's theme.
 */
export function mergeControls(labels: { accept?: string; reject?: string } = {}): (type: "accept" | "reject", action: (event: MouseEvent) => void) => HTMLElement {
  return (type, action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.slot = `merge-${type}`;
    button.className = buttonVariants({ variant: type === "accept" ? "default" : "outline", size: "sm", clickEffect: false });
    button.textContent = type === "accept" ? (labels.accept ?? "Accept") : (labels.reject ?? "Reject");
    // On mousedown, as the package's own buttons: a click would move the caret into the chunk first.
    button.onmousedown = action;
    return button;
  };
}
