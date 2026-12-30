// No `"use client"` here, and `client-boundary.test.ts` is what caught the first version that had
// one: this module holds no state, no effect and no handler of its own. `streamdown/dist/index.js`
// opens with the directive itself, so importing it establishes the boundary — a second one here
// would opt the wrapper out of server rendering for nothing.
import { CheckIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, Loader2Icon, Maximize2Icon, RotateCcwIcon, XIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { Streamdown, defaultRehypePlugins, type StreamdownProps } from "streamdown";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from "@kanzo-tech/ui";

/**
 * **A message's text, as the markdown a model streams.**
 *
 * A model answering in prose may emit a `**bold`, a list or a fence at any moment. The hard part is
 * not the markdown — it is the *incomplete* markdown: a stream delivers `**bo`, then `**bold`, then
 * `**bold**`, and a parser that renders each of those honestly makes the answer flicker between
 * literal asterisks and emphasis as it completes. Streamdown exists to close those, and closing
 * them well is a parser's worth of work rather than a component's.
 *
 * ## Safe by default
 *
 * A model's markdown is untrusted text. An image in it is a request the reader's browser makes to
 * whoever the model named — a tracking pixel, or the channel a prompt injection reads a secret out
 * through — so **no image loads**, remote or `data:`; a `javascript:` link is dropped and any other
 * asks the reader before it opens (Streamdown's link check). A host that renders its own
 * authored markdown reopens this with Streamdown's own props: `rehypePlugins` and `linkSafety`.
 *
 * ## The animation is Streamdown's, not ours
 *
 * `animated` with `sep: "word"` cascades each word in as it arrives, from Streamdown's own
 * `animate.ts`; there is no second implementation of the cascade here.
 *
 * **A message that mounts complete did not arrive**, so `streaming` also decides whether anything
 * animates at all — a transcript loaded from history must not replay itself, which no Streamdown
 * prop says and so is spelled here.
 */
export interface MessageMarkdownProps
  extends Omit<StreamdownProps, "children" | "mode" | "animated"> {
  /** The answer so far, as markdown. Grows; never rewritten. */
  children: string;
  /** More is coming: closes the incomplete markdown, animates the arrival, draws the caret. */
  streaming?: boolean;
  /**
   * Renames the part. Declared here and nowhere else in the package: every other component takes
   * `slot` for free from `React.HTMLAttributes`, and `StreamdownProps` is react-markdown's
   * `Options` rather than the attributes of an element, so it carries no `slot` to inherit.
   */
  slot?: string;
}

/**
 * Streamdown's own pipeline — raw HTML, sanitised, then hardened — with the hardening shut: no image
 * prefix is allowed and no `data:` image, so `![x](https://…)` draws nothing; links keep Streamdown's own
 * protocols and ask the reader first.
 */
const SAFE: NonNullable<StreamdownProps["rehypePlugins"]> = [
  defaultRehypePlugins.raw!,
  defaultRehypePlugins.sanitize!,
  [(defaultRehypePlugins.harden as [never])[0], { allowedImagePrefixes: [], allowedLinkPrefixes: ["*"], allowDataImages: false }],
];

/**
 * **A block in a message is read, and copied — not downloaded or blown up.** Streamdown
 * gives each a download and a fullscreen button; a chat's answer is not where a file is made or a view
 * enlarged (a data answer's table is a tile the host draws, and its tile goes on a dashboard, where
 * those verbs are). Copy stays. A host that wants them back passes Streamdown's own `controls`.
 */
const CONTROLS: NonNullable<StreamdownProps["controls"]> = {
  code: { copy: true, download: false },
  mermaid: { copy: true, download: false, fullscreen: false, panZoom: false },
};

/** Streamdown's controls drawn with the library's icons, lucide's, so a copy here is the copy everywhere else. */
const ICONS: NonNullable<StreamdownProps["icons"]> = {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  Loader2Icon,
  Maximize2Icon,
  RotateCcwIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
};

/**
 * **A table in a message is the library's `Table` in one frame**, as a query's rows are drawn beside
 * it — not Streamdown's, which frames the table in a bordered, tinted box and then borders the table
 * again inside it. One border, the whole box's; the rule between rows is the one every other table
 * in the product draws. Streamdown's
 * table controls go with its frame; copy is the one that would remain, and a table worth keeping is
 * one the answer shows as a tile instead (Ask's instructions say so).
 * react-markdown hands each component its hast `node`, which is not an attribute, so it is dropped.
 */
const bare = <P extends object>(props: P & { node?: unknown }): P => {
  const own = { ...props };
  delete own.node;
  return own;
};
const COMPONENTS: NonNullable<StreamdownProps["components"]> = {
  table: (props) => (
    <div className="my-3 overflow-x-auto rounded-lg border" data-slot="message-table">
      <Table {...bare(props)} />
    </div>
  ),
  thead: (props) => <TableHeader {...bare(props)} />,
  tbody: (props) => <TableBody {...bare(props)} />,
  tr: (props) => <TableRow {...bare(props)} />,
  th: (props) => <TableHead {...bare(props)} />,
  td: (props) => <TableCell {...bare(props)} />,
};

/** Milliseconds between one arriving word and the next. */
const STAGGER = 18;

export const MessageMarkdown = (props: MessageMarkdownProps) => {
  const { children, streaming = false, className, slot, ...rest } = props;

  return (
    // The element exists so the part has one. `Streamdown` renders a `div` of its own but drops
    // every prop it does not consume — measured, not assumed, and `markdown.test.tsx` is what keeps
    // it measured: `data-slot` and `data-streaming` handed to it reach no attribute at all. So the
    // two things a consumer selects on are written here, on an element we own, and only
    // Streamdown's own options are passed down.
    <div
      className={cn("min-w-0 break-words", className)}
      data-streaming={streaming || undefined}
      data-slot={slot ?? "message-markdown"}
    >
      <Streamdown
        animated={streaming ? { sep: "word", stagger: STAGGER } : false}
        // Streamdown's own caret, rather than a `<span>` of ours: it belongs at the
        // end of the last *rendered* block, which only the renderer knows — a caret appended by us
        // would sit after a table rather than inside the paragraph the model is still writing.
        caret={streaming ? "block" : undefined}
        mode={streaming ? "streaming" : "static"}
        // The whole point. `false` renders `**bo` as two asterisks and a `bo`.
        parseIncompleteMarkdown={streaming}
        components={COMPONENTS}
        controls={CONTROLS}
        icons={ICONS}
        linkSafety={{ enabled: true }}
        rehypePlugins={SAFE}
        {...rest}
      >
        {children}
      </Streamdown>
    </div>
  );
};
