"use client";

import { ark } from "@ark-ui/react/factory";
import * as React from "react";
import { PencilIcon } from "lucide-react";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import type { UseChatHelpers } from "@ai-sdk/react";
import { Button, cn, DiagnosticList, Problem, type ProblemProps, Skeleton, Suggestion, Suggestions } from "@kanzo-tech/ui";
import { PILLS } from "./pills.js";
import { Conversation, ConversationContent, ConversationScrollButton } from "./conversation.js";
import { MessageMarkdown } from "./markdown.js";
import { Message, MessageContent, MessageList } from "./message.js";
import {
  PromptInput,
  PromptInputHeader,
  type PromptInputMention,
  PromptInputSubmit,
  type PromptInputSubmitTranslations,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "./prompt-input.js";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "./reasoning.js";
import type { Proposal } from "./task/index.js";
import { Working } from "./working.js";
import type { KeptChat } from "./kept-chat.js";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput, type ToolOutcome, type ToolPart, type ToolTranslations, working } from "./tool.js";

/** Every word `Chat` draws — its own, its submit button's and its tool calls' states. English by default. */
export interface ChatTranslations extends PromptInputSubmitTranslations, ToolTranslations {
  /** The composer's placeholder. */
  placeholder: string;
  /** The button that opens one of the reader's sent messages to edit and send again. */
  edit: string;
  /** Announced to a screen reader with the error that stopped an answer. */
  failed: string;
  /** Where the answer will be, from the question sent until the model's first word. */
  waiting: string;
  /** Announced with the failure of a kept chat that could not be read. */
  unread: string;
  /** Announced with the failure of a kept chat's last save. */
  unsaved: string;
  /** The folded work's line while it goes on and no step has a line of its own yet. */
  working: string;
  /** The folded work's line once it is done: how many calls it made, by tool name. */
  worked: (calls: Readonly<Record<string, number>>) => string;
}

const ENGLISH: Omit<ChatTranslations, keyof PromptInputSubmitTranslations | keyof ToolTranslations> = {
  placeholder: "Ask anything…",
  edit: "Edit message",
  failed: "The answer stopped:",
  waiting: "Thinking…",
  unread: "The conversation could not be opened:",
  unsaved: "The conversation was not saved:",
  working: "Working…",
  worked: (calls) => {
    const n = Object.values(calls).reduce((a, b) => a + b, 0);
    return `Used ${n} tool${n === 1 ? "" : "s"}`;
  },
};

/**
 * How a host draws its own tools, by tool name. Each gets the call's part — typed, when the host's
 * messages are (`InferAgentUIMessage<typeof agent>`) — at **every** state, and what it returns is
 * drawn inside the tool's frame in place of its input and output: the statement as it is written,
 * a result card, a chart, an action that takes the result somewhere. A renderer that only wants the
 * result switches on `part.state`.
 *
 * `stopped` is true when the call will never settle: the reader pressed Stop, or a kept transcript
 * was cut mid-call. The AI SDK leaves such a part at the state it reached, so it is derived here.
 */
export type ChatToolRenderers = Record<string, (part: ToolPart, call: { stopped: boolean }) => React.ReactNode>;

/**
 * How a host draws its data parts, by name — the AI SDK's *Streaming Custom Data*: `answer` draws
 * each `data-answer` part. Each gets the part — written again under its `id` as the stream goes, so
 * it is drawn at every state it is written in — and whether its message is still being written:
 * a part that will be written no more is `stopped`. A part with no renderer is not drawn.
 */
export type ChatDataRenderers = Record<string, (part: { type: `data-${string}`; id?: string; data: unknown }, message: { stopped: boolean }) => React.ReactNode>;

/**
 * What `Chat` reads from `useAgentChat` or `useChat` — the helpers, not the hook, so any chat state
 * can drive it. `error` is whatever stopped the answer: `useAgentChat`'s thrown value, or
 * `useChat`'s `Error`. `kept` is a kept chat's state: while it is read `Chat` is its skeleton, and one
 * that could not be read is said, with nothing to send it.
 */
type ChatState<M extends UIMessage> = Pick<UseChatHelpers<M>, "messages" | "status" | "sendMessage" | "stop" | "regenerate"> & {
  error: unknown;
  kept?: Pick<KeptChat<M>, "state" | "error">;
};

/** A message `Chat` sends: what `sendMessage` takes — `{ text }`, or the message's `parts`. */
export type ChatMessage<M extends UIMessage> = NonNullable<Parameters<UseChatHelpers<M>["sendMessage"]>[0]>;

/**
 * Questions to start from, while the conversation is empty — a Task's offers (`propose`, or
 * `askOffers`), listed under the empty state (above the composer, for a boxed one), taken whole. **Pressing one sends its value, never
 * its words**, so what the Task checked is what is asked: a string as the message's text, anything
 * else as the message `message` makes of it — Ask's spec as the question `questionOf(spec)` words.
 * The pill reads the message's text. Passing `proposals` at all,
 * even empty, holds the strip's row.
 */
export type ChatProposals<M extends UIMessage, V> =
  | { proposals?: readonly Proposal<string>[]; message?: (value: string) => ChatMessage<M> }
  | { proposals: readonly Proposal<V>[]; message: (value: V) => ChatMessage<M> };

interface ChatOwnProps<M extends UIMessage> {
  /** `useChat(...)`'s return. */
  chat: ChatState<M>;
  tools?: ChatToolRenderers;
  data?: ChatDataRenderers;
  /** What the panel says before the first question. */
  empty?: React.ReactNode;
  /**
   * More questions are on their way. Drawn as pills in skeleton beside the ones that arrived, as
   * many as make up the strip.
   */
  proposing?: boolean;
  /**
   * Words in place of the pills when there are none — proposing failed, or found nothing — as
   * `Assist` puts in place of its candidates. The host's to word: a failure as its `Problem`, with a retry.
   */
  notice?: React.ReactNode;
  /**
   * What the next question will be asked over, shown in the composer beside Send — the reader's
   * selection as a pill, the way Copilot Chat and Cursor show the context a prompt carries. Read-only:
   * it changes where the selection is made, never here.
   */
  context?: React.ReactNode;
  /**
   * What the next message carries, above the field (`PromptInputHeader`) — the host's **+** first,
   * then each file as an `Attachment`, as Zed's agent panel holds its context above the message
   * editor; the row under the field is left to the model and Send. Apart
   * from `context` because the two wrap differently: a row of pills takes as many lines as it needs
   * across the whole composer, and the controls beside Send stay one short row. Put in `context`,
   * five pills and a picker wrapped one to a line in a narrow panel and pushed Send to the corner.
   */
  header?: React.ReactNode;
  /**
   * What is waiting on the reader, drawn just above the composer whether or not the transcript has
   * started — the Assistant's edits to review, as Zed's agent panel holds *N files changed · Reject
   * all · Keep all* on top of its message editor. The host draws it whole; nothing here reads it.
   * Unlike the strip of questions, it stays once the conversation starts, because what waits is
   * what the conversation made. What would reverse it: a second host whose waiting thing belongs in
   * the transcript, which is where a message's own output already goes.
   */
  pending?: React.ReactNode;
  /**
   * What `@` names in the composer, as `PromptInputTextarea` takes them. A pick takes the `@…` out of
   * the draft, which is `Chat`'s, and hands the host the item's value to show where the message's
   * context goes — the composer is `Chat`'s, so the host could not have done the first half.
   */
  mentions?: readonly PromptInputMention[];
  /** One was picked: its value. */
  onMention?: (value: string) => void;
  /** The host's words for a failure's code, as `Problem` takes them. */
  describe?: ProblemProps["describe"];
  /**
   * A step's line in the folded work, by its call: what the call is for, in the reader's words — Ask's
   * `query` says its `title`. Also the work's line while that call runs. The tool's name by default.
   */
  label?: (part: ToolPart) => React.ReactNode;
  /**
   * How a call that returned ended, read from its result: Assistant's `check` says *1 error* when
   * fossil found one, where the state alone says *Done*. Asked only of a call whose result arrived.
   */
  outcome?: (part: ToolPart) => ToolOutcome | undefined;
  /**
   * Tools whose result the answer places — Ask's `show`, its chart. Called, each is a step of the
   * work like any other; its result carries a `ref`, and a line of the answer that is that ref in
   * double brackets (`[[chart-1]]`) is where the host's renderer draws it, with no frame. One the
   * answer never placed is drawn under it once it is written.
   */
  answers?: readonly string[];
  /**
   * Drawn under each assistant message once it is written — what the host says of an answer. Gets
   * the message and the transcript, so it can read the question the message answers.
   */
  after?: (message: M, messages: readonly M[]) => React.ReactNode;
  /**
   * Drawn above each message of the reader's once its turn is over — what the host says of a
   * request, as Zed draws *Restore checkpoint* above a message that changed the project. Gets the
   * message and the transcript. Not while the turn it opened is still being answered.
   */
  before?: (message: M, messages: readonly M[]) => React.ReactNode;
  translations?: Partial<ChatTranslations>;
  /**
   * Where the composer stands. `foot` (the default): at the foot of the panel it is docked in, inset
   * from its edges. `box`: in a page rather than docked — a home screen's composer under its
   * heading — and there is no transcript until the first message, so nothing holds room above it:
   * the page around it is the opening, `empty` is not drawn, and the questions to start from sit
   * just above the composer. Either way it is the same rounded box.
   */
  composer?: "foot" | "box";
  className?: string;
}

export type ChatProps<M extends UIMessage, V = string> = ChatOwnProps<M> & ChatProposals<M, V>;

/** The words a message says — its text, or its text parts — which is what its pill reads. */
const wordsOf = <M extends UIMessage>(message: ChatMessage<M>): string =>
  "text" in message && typeof message.text === "string"
    ? message.text
    : ((message as { parts?: readonly { type: string; text?: string }[] }).parts ?? [])
        .flatMap((part) => (part.type === "text" && part.text ? [part.text] : []))
        .join(" ");

/** The `ref` an `answers` call's result carries: the name its answer places it by. */
const refOf = (part: ToolPart): string | undefined => {
  const ref = part.state === "output-available" ? (part.output as { ref?: unknown } | null)?.ref : undefined;
  return typeof ref === "string" ? ref : undefined;
};

/** A line that is a chart's place, and nothing else: `[[chart-1]]`. */
const PLACE = /^[ \t]*\[\[([\w-]+)\]\][ \t]*$/gm;

/**
 * `text` without a place half-written at its end (`[[cha`), and the blanks and line break before it.
 * Found from the last `[`, not by a pattern that starts with the blanks: one run at every offset of a
 * long run of tabs, which is quadratic on what a model writes (CodeQL, polynomial regex).
 */
function withoutHalfPlace(text: string): string {
  const open = text.lastIndexOf("[");
  if (open === -1 || !/^[\w-]*\]?$/.test(text.slice(open + 1))) return text;
  const start = text[open - 1] === "[" ? open - 1 : open;
  let end = start;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  if (text[end - 1] === "\n") end--;
  return text.slice(0, end);
}

/**
 * An answer's words cut at each line that places a chart: the words, and the refs between them. While
 * the words still stream, a place half-written at their end (`[[cha`) is held back rather than shown as
 * brackets, and only the last words stream.
 */
function placesOf(text: string, streaming: boolean): ({ words: string; streaming: boolean } | { ref: string })[] {
  const shown = streaming ? withoutHalfPlace(text) : text;
  const pieces: ({ words: string; streaming: boolean } | { ref: string })[] = [];
  let from = 0;
  for (const place of shown.matchAll(PLACE)) {
    const words = shown.slice(from, place.index).trim();
    if (words) pieces.push({ words, streaming: false });
    pieces.push({ ref: place[1]! });
    from = place.index + place[0].length;
  }
  const last = shown.slice(from).trim();
  if (last || streaming) pieces.push({ words: last, streaming });
  return pieces;
}

/**
 * A conversation with a model, whole: the transcript, the model's reasoning and calls as they
 * happen, markdown that streams, and a composer that sends, stops and retries. A host brings the
 * chat (`useChat`) and draws its own tools' results and data parts; everything else is here.
 *
 * Each part is drawn from the AI SDK's own message parts, so nothing is translated on the way in:
 * text as markdown, `reasoning` folded away, every tool call in its frame with the SDK's state.
 */
export function Chat<M extends UIMessage, V = string>(props: ChatProps<M, V>) {
  const { chat, tools = {}, data = {}, label, outcome, answers = [], empty, proposing = false, notice, context, header, pending, mentions, onMention, describe, after, before, translations, composer = "foot", className } = props;
  // One shape for both arms: a string's message is its text, unless the host says otherwise.
  const proposals = props.proposals as readonly Proposal<unknown>[] | undefined;
  const message = (props.message ?? ((value: string) => ({ text: value }))) as (value: unknown) => ChatMessage<M>;
  const t = { ...ENGLISH, ...translations };
  const [draft, setDraft] = React.useState("");
  const [editing, setEditing] = React.useState<{ id: string; text: string } | null>(null);
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const last = chat.messages.at(-1);
  const lastAsked = [...chat.messages].reverse().find((m) => m.role === "user");
  const kept = chat.kept;
  if (kept?.state === "loading") {
    return (
      <ChatSkeleton
        className={className}
        empty={empty}
        proposals={proposals !== undefined || proposing ? PILLS : 0}
        translations={translations}
      />
    );
  }
  const unread = kept?.state === "failed";

  const ask = (text: string) => {
    if (!text.trim()) return;
    void chat.sendMessage({ text });
    setDraft("");
  };

  // A docked chat lists its questions under the empty state, as T3 Chat does; a boxed one, which
  // draws no empty state, just above its composer.
  const opening = composer === "foot";
  const strip =
        chat.messages.length === 0 &&
        (proposals !== undefined || proposing) && (
          <Suggestions
            className={LIST}
            pending={proposing ? PILLS - (proposals?.length ?? 0) : 0}
          >
            {proposals?.map((p) => {
              const sent = message(p.value);
              const words = wordsOf(sent);
              return (
                <Suggestion
                  className={ROW}
                  description={p.rationale}
                  key={p.id}
                  variant="ghost"
                  onSelect={() => {
                    void chat.sendMessage(sent);
                    setDraft("");
                  }}
                  value={words}
                >
                  {words}
                </Suggestion>
              );
            })}
            {!proposing && !proposals?.length && notice}
          </Suggestions>
        );

  return (
    <ChatFrame
      className={className}
      composer={
        <PromptInput
          className={composer === "foot" ? FOOT : undefined}
          inert={unread}
          onSubmit={(event) => {
            event.preventDefault();
            // Only the button stops an answer. Enter from the field carries no submitter, and the
            // reader typing the next question while this one streams meant the next one, not Stop —
            // it stopped the answer and kept the draft, which read as a composer that did nothing.
            if (busy) {
              if ((event.nativeEvent as SubmitEvent).submitter) void chat.stop();
            } else if (chat.status === "error" && !draft.trim()) void chat.regenerate();
            else ask(draft);
          }}
        >
          {header !== undefined && <PromptInputHeader>{header}</PromptInputHeader>}
          <PromptInputTextarea
            mentions={mentions}
            onChange={(event) => setDraft(event.target.value)}
            onMention={(value, text) => {
              setDraft(text);
              onMention?.(value);
            }}
            placeholder={t.placeholder}
            value={draft}
          />
          <PromptInputToolbar>
            <PromptInputTools>{context}</PromptInputTools>
            <PromptInputSubmit status={chat.status} translations={translations} />
          </PromptInputToolbar>
        </PromptInput>
      }
      pending={pending}
      slot="chat"
      transcript={opening || chat.messages.length > 0}
      strip={!opening && strip}
    >
      {chat.messages.length === 0 ? (
        <ChatOpening empty={empty} strip={strip} />
      ) : (
        <MessageList>
          {chat.messages.map((m) => (
            <React.Fragment key={m.id}>
            {before && m.role === "user" && !(busy && m === lastAsked) && before(m, chat.messages)}
            <Message role={m.role}>
              {editing?.id === m.id ? (
                /**
                 * **A sent message edits in place, and sending it again drops every turn after it.**
                 * Zed's agent panel opens the message where it stands and regenerates from there;
                 * the AI SDK's `sendMessage({ text, messageId })` is that operation — it replaces the
                 * message and what followed it — so nothing here keeps a branch. The editor is the
                 * composer itself, so Enter, Shift+Enter and the button behave as they do below;
                 * Escape puts the message back. What would reverse it: a host that must keep the
                 * turns an edit replaces, which is a branch the SDK does not model.
                 */
                <PromptInput
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!editing.text.trim()) return;
                    void chat.sendMessage({ text: editing.text, messageId: m.id });
                    setEditing(null);
                  }}
                  slot="chat-edit"
                >
                  <PromptInputTextarea
                    autoFocus
                    onChange={(event) => setEditing({ id: m.id, text: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setEditing(null);
                    }}
                    value={editing.text}
                  />
                  <PromptInputToolbar>
                    <PromptInputSubmit translations={translations} />
                  </PromptInputToolbar>
                </PromptInput>
              ) : (
                <MessageContent className={m.role === "user" ? "relative pe-10" : undefined}>
                  {m.role === "user" && !busy && !unread && (
                    <Button
                      aria-label={t.edit}
                      className="absolute end-1.5 top-1.5 opacity-0 focus-visible:opacity-100 group-hover/message:opacity-100"
                      onClick={() => setEditing({ id: m.id, text: wordsOf(m) })}
                      size="icon-sm"
                      variant="ghost"
                    >
                      <PencilIcon />
                    </Button>
                  )}
                  {(() => {
                    const streaming = busy && m === last;
                    const drawn = (part: M["parts"][number], i: number, folded: boolean): React.ReactNode => {
                      const key = `${m.id}-${i}`;
                      if (part.type === "text") {
                        if (m.role === "user")
                          return (
                            <p className="whitespace-pre-wrap break-words" key={key}>
                              {part.text}
                            </p>
                          );
                        return (
                          <MessageMarkdown className={folded ? "text-muted-foreground text-sm" : undefined} key={key} streaming={streaming && part.state === "streaming"}>
                            {part.text}
                          </MessageMarkdown>
                        );
                      }
                      if (part.type === "reasoning")
                        return folded ? (
                          <p className="whitespace-pre-wrap break-words text-muted-foreground text-sm" key={key}>
                            {part.text}
                          </p>
                        ) : (
                          <Reasoning key={key} part={part} />
                        );
                      if (part.type.startsWith("data-")) {
                        const draw = data[part.type.slice("data-".length)];
                        return draw ? <React.Fragment key={key}>{draw(part as Parameters<typeof draw>[0], { stopped: !streaming })}</React.Fragment> : null;
                      }
                      if (isToolUIPart(part)) {
                        const draw = tools[getToolName(part)];
                        const stopped = !streaming && working(part.state);
                        if (!folded && answers.includes(getToolName(part))) return draw ? <React.Fragment key={key}>{draw(part, { stopped })}</React.Fragment> : null;
                        return (
                          <Tool key={key} opens={!folded} outcome={part.state === "output-available" ? outcome?.(part) : undefined} part={part} stopped={stopped} translations={translations}>
                            <ToolHeader>{label?.(part)}</ToolHeader>
                            <ToolContent>
                              {draw ? (
                                draw(part, { stopped })
                              ) : (
                                <>
                                  <ToolInput />
                                  <ToolOutput />
                                </>
                              )}
                            </ToolContent>
                          </Tool>
                        );
                      }
                      return null;
                    };
                    const parts = m.parts.map((part, i) => [part, i] as const);
                    const end = m.role === "assistant" ? parts.reduce((at, [part], i) => (isToolUIPart(part) ? i : at), -1) : -1;
                    if (end < 0) return parts.map(([part, i]) => drawn(part, i, false));
                    // **The work folded into one line, the answer under it** — as Databricks Genie's
                    // *Analysis*, Hex's threads and Claude's own tool use fold theirs: the steps, the
                    // words between them and any thinking are open while the work goes on, its line
                    // saying what it does now; once the answer begins they fold away into how many calls
                    // they made, and each call is closed, its line what it was for.
                    //
                    // **The answer is one stretch of words, streamed** — as T3 Chat and Claude write
                    // theirs — with each chart where the words place it: the model shows its charts as
                    // steps of the work, then writes, and a line `[[ref]]` is the chart whose result
                    // carries that `ref`. Drawn where it was called instead, each chart cost the answer
                    // a pause: the words up to it, the call, the next model call, the words after.
                    const work = parts.slice(0, end + 1);
                    const rest = parts.slice(end + 1);
                    const answerParts = parts.flatMap(([part]) => (isToolUIPart(part) && answers.includes(getToolName(part)) && refOf(part) ? [part] : []));
                    const placed = new Set<string>();
                    const composed = rest.flatMap(([part, i]): React.ReactNode[] => {
                      if (part.type !== "text") return [drawn(part, i, false)];
                      return placesOf(part.text, streaming && part.state === "streaming").map((piece, at) => {
                        const key = `${m.id}-${i}-${at}`;
                        if ("words" in piece)
                          return (
                            <MessageMarkdown key={key} streaming={piece.streaming}>
                              {piece.words}
                            </MessageMarkdown>
                          );
                        const chart = answerParts.find((answer) => refOf(answer) === piece.ref);
                        if (!chart) return null;
                        placed.add(piece.ref);
                        const draw = tools[getToolName(chart)];
                        return draw ? <React.Fragment key={key}>{draw(chart, { stopped: false })}</React.Fragment> : null;
                      });
                    });
                    // A chart the words never placed is still the answer's: under them, once they are written.
                    const unplaced = streaming ? [] : answerParts.filter((answer) => !placed.has(refOf(answer)!));
                    const answering = rest.some(([part]) => part.type === "text" && part.text);
                    // What it does now: the call under way, by its line; between calls, the model is thinking.
                    const now = work.find(([part]) => isToolUIPart(part) && working(part.state))?.[0];
                    const calls: Record<string, number> = {};
                    for (const [part] of work) if (isToolUIPart(part)) calls[getToolName(part)] = (calls[getToolName(part)] ?? 0) + 1;
                    const doing = streaming && !answering;
                    const line = doing ? (now && isToolUIPart(now) ? label?.(now) ?? getToolName(now) : t.working) : t.worked(calls);
                    return (
                      <>
                        <Reasoning part={{ type: "reasoning", text: "", state: doing ? "streaming" : "done" }} slot="chat-work">
                          <ReasoningTrigger>{line}</ReasoningTrigger>
                          {/* The steps at the column's width, without reasoning's rail: Zed draws its
                              calls so, and the rail ate a narrow panel's width for a line that said
                              nothing the fold's own line does not. */}
                          <ReasoningContent className="ms-0 flex flex-col gap-2 whitespace-normal border-s-0 ps-0">{work.map(([part, i]) => drawn(part, i, true))}</ReasoningContent>
                        </Reasoning>
                        {composed}
                        {unplaced.map((answer) => {
                          const draw = tools[getToolName(answer)];
                          return draw ? <React.Fragment key={`${m.id}-${answer.toolCallId}`}>{draw(answer, { stopped: false })}</React.Fragment> : null;
                        })}
                      </>
                    );
                  })()}
                  {after && m.role === "assistant" && !(busy && m === last) && after(m, chat.messages)}
                </MessageContent>
              )}
            </Message>
            </React.Fragment>
          ))}
          {/* Sent, and nothing back yet: the answer's place, held where it will be — the busy Send
              button alone says nothing in the transcript, which is where the reader is looking. */}
          {chat.status === "submitted" && (
            <Message role="assistant" slot="chat-waiting">
              <MessageContent>
                <Working className="gap-1.5 text-xs [&>svg]:size-3.5">{t.waiting}</Working>
              </MessageContent>
            </Message>
          )}
        </MessageList>
      )}
      {chat.error !== undefined && (
        // Through `Problem`, as every failure in the library is drawn: a coded one shows its code and
        // takes the host's `describe`. The live region says what the list is.
        <div data-slot="chat-error" role="alert">
          <span className="sr-only">{t.failed}</span>
          <DiagnosticList>
            <Problem describe={describe} error={chat.error} />
          </DiagnosticList>
        </div>
      )}
      {(kept?.state === "failed" || kept?.state === "unsaved") && (
        <div data-slot="chat-kept-error" role="alert">
          <span className="sr-only">{unread ? t.unread : t.unsaved}</span>
          <DiagnosticList>
            <Problem describe={describe} error={kept.error} />
          </DiagnosticList>
        </div>
      )}
    </ChatFrame>
  );
}

/**
 * **The composer is a rounded box, docked or not**, inset from the panel's edges at its foot, as
 * Claude's and T3 Chat's are. It was the panel's foot, Zed's way: no border but a line above, no
 * corner, no shadow. In keasy's Ask that read as a line with loose controls under a gap (Ángel: "el
 * chat se ve feo... basate en claude o en t3chat"), the complaint the page's composer had already
 * made. What would reverse it: a panel so narrow that the inset costs the field its line.
 */
const FOOT = "mx-3 mb-3 w-auto";

/**
 * **The questions to start from are a list, as T3 Chat draws them**: a row each, left-aligned, a
 * rule between, as wide as a short sentence. They were pills, centred and stacked above the
 * composer, which in a narrow panel read as three buttons pressed against the field. The rows sit
 * under the empty state (`ChatOpening`), or above a boxed composer, which has none.
 *
 * The list holds the room of `PILLS` rows (each row is `h-10`, its rule inside it), whatever it holds: the skeleton's rows, the offers as they arrive, fewer
 * offers, or the notice that proposing failed. So the empty state above it never moves when the
 * chat replaces its skeleton (`docs/scripts/chat-frame.e2e.mjs`, the jump #53 was).
 */
const LIST = "mx-auto min-h-30 w-full max-w-sm flex-col flex-nowrap items-stretch gap-0 [&>button:not(:last-of-type)]:border-b [&>button:not(:last-of-type)]:border-b-border";
const ROW = "h-10 w-full justify-start rounded-none px-1 py-0 text-start font-normal text-muted-foreground hover:bg-transparent hover:text-foreground";

interface ChatFrameProps extends React.ComponentProps<typeof ark.div> {
  /** Between the transcript and the composer: the questions to start from, while there are any. */
  strip?: React.ReactNode;
  /** Between the strip and the composer: what waits on the reader, the whole conversation long. */
  pending?: React.ReactNode;
  /** Below the transcript: the composer, live or inert. */
  composer: React.ReactNode;
  /** Whether the transcript is drawn at all. Not, a boxed composer's before the first message. */
  transcript?: boolean;
}

/**
 * The one layout `Chat` and `ChatSkeleton` share, so the skeleton cannot drift from what replaces
 * it: the scrolling transcript (padding, width and pin are `ConversationContent`'s), then the
 * strip of questions to start from, then the composer. It fills its container whether that is a
 * flex column (`flex-1`) or a block with a height (`h-full`), so a host does not have to wrap the
 * two the same way for them to match.
 */
function ChatFrame(props: ChatFrameProps) {
  const { strip, pending, composer, transcript = true, children, className, slot, ...rest } = props;
  return (
    <ark.div className={cn("flex h-full min-h-0 flex-1 flex-col gap-3", className)} {...rest} data-slot={slot}>
      {transcript && (
        <Conversation>
          <ConversationContent>{children}</ConversationContent>
          <ConversationScrollButton />
        </Conversation>
      )}
      {/* What sits above the composer is inset as the transcript is (`ConversationContent`'s `px-4`). */}
      {(strip || pending) && (
        <div className="flex flex-col gap-3 px-4">
          {strip}
          {pending}
        </div>
      )}
      {composer}
    </ark.div>
  );
}

/** What an empty conversation shows, centred in the panel: the host's empty state, then the questions to start from. */
function ChatOpening({ empty, strip }: { empty: React.ReactNode; strip?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center" data-slot="chat-empty">
      {empty && <div className="flex flex-col items-center gap-4">{empty}</div>}
      {strip}
    </div>
  );
}

export interface ChatSkeletonProps extends React.ComponentProps<typeof ark.div> {
  /** The same `empty` the `Chat` will be given; a placeholder of its size when omitted. */
  empty?: React.ReactNode;
  /** How many pills to hold room for. `0` for a chat that offers none. */
  proposals?: number;
  translations?: Partial<Pick<ChatTranslations, "placeholder">>;
}

/**
 * `Chat` before it can be drawn — the schema still loading, the agent not yet built — in `Chat`'s
 * own layout: the empty state, the pills in skeleton, and the composer, inert. The composer is the
 * real one rather than a block of its size, so the two cannot drift apart and nothing jumps when
 * the chat replaces it.
 */
export function ChatSkeleton(props: ChatSkeletonProps) {
  const { empty, proposals = PILLS, translations, slot, ...rest } = props;
  const t = { ...ENGLISH, ...translations };
  return (
    <ChatFrame
      aria-busy
      composer={
        <PromptInput className={FOOT} inert>
          <PromptInputTextarea disabled placeholder={t.placeholder} />
          <PromptInputToolbar>
            <PromptInputTools />
            <PromptInputSubmit disabled />
          </PromptInputToolbar>
        </PromptInput>
      }
      {...rest}
      slot={slot ?? "chat-skeleton"}
    >
      <ChatOpening
        strip={proposals > 0 && <Suggestions className={LIST} pending={proposals} />}
        empty={
          empty ?? (
            <>
              <Skeleton className="size-10 rounded-full" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </>
          )
        }
      />
    </ChatFrame>
  );
}
