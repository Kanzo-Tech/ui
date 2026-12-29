// @kanzo-tech/ai — the surfaces that know a model is on the other end. Two capabilities, one door
// each: a field the model helps fill (`AssistProvider` + `Assist`) and a conversation with one
// (`Chat`, over `useAgentChat`). The parts a conversation is drawn with are exported beside it, for a host
// that draws a transcript `Chat` does not. The model behind them is the AI SDK, reached
// directly and imported from `ai` by name; a model in the page is `@kanzo-tech/ai/local`. Asking questions of data — an agent that answers with a dashboard tile, and
// the card it is drawn in — is `@kanzo-tech/ai/data`, because it needs `@kanzo-tech/analytics`
// and its peers, which this barrel must not.
//
// Depends on @kanzo-tech/ui, never the reverse. A consumer who wants a Button never pays for a
// transcript.

export { AssistProvider, Assist } from "./assist.js";
export type { AssistProviderProps, AssistProps, AssistTranslations } from "./assist.js";
// What a field is offered is the Task's `Proposal<string>`, imported from `@kanzo-tech/ai/task` with
// the rest of a Task's types — one name, one door.
export type { AssistEvent } from "./engine.js";

export { Chat, ChatSkeleton } from "./chat.js";
export type {
  ChatMessage,
  ChatProposals,
  ChatProps,
  ChatSkeletonProps,
  ChatDataRenderers,
  ChatToolRenderers,
  ChatTranslations,
} from "./chat.js";

// The parts `Chat` draws with, for a transcript of the host's own: the scroll region that follows
// the tail only while the reader is there, a turn, a tool call bound to its AI SDK part, a model's
// reasoning folded away, and the composer.
export { Conversation, ConversationContent, ConversationScrollButton } from "./conversation.js";
export { Message, MessageContent, MessageList } from "./message.js";
export type { MessageProps } from "./message.js";
export { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "./tool.js";
export type { ToolPart, ToolTranslations } from "./tool.js";
export { Reasoning, ReasoningContent, ReasoningTrigger } from "./reasoning.js";
export type { ReasoningProps } from "./reasoning.js";
export {
  PromptInput,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "./prompt-input.js";
export type { PromptInputMention, PromptInputSubmitProps, PromptInputSubmitTranslations, PromptInputTextareaProps } from "./prompt-input.js";

// The parts a conversation whose turns the host decides is drawn with, beyond the transcript's: work
// under way, said; a model in the page, as it loads; and a point in the transcript the host can go
// back to. A question put to the person is `@kanzo-tech/ui`'s `Question`, and what a model offers its
// `Suggestions`: neither knows a model exists.
export { Working, type WorkingProps } from "./working.js";
export { ModelBadge } from "./model-badge.js";
export type { ModelLoad } from "./model-load.js";
export { ModelSelector } from "./model-selector.js";
export type { ModelOption, ModelSelectorProps, ModelSelectorTranslations } from "./model-selector.js";
export type { ModelBadgeProps, ModelBadgeTranslations, RemoteModel } from "./model-badge.js";
export { Checkpoint, CheckpointIcon, CheckpointTrigger } from "./checkpoint.js";
export type { CheckpointTranslations, CheckpointTriggerProps } from "./checkpoint.js";

// The steps of the work, and what the thread rests on: a list of what is done, under way, waiting on
// the reader and still to come; and the sources the conversation reads, folded above it.
export { ChainOfThought, ChainOfThoughtStep } from "./chain-of-thought.js";
export type { ChainOfThoughtStatus, ChainOfThoughtStepProps, ChainOfThoughtTranslations } from "./chain-of-thought.js";
export { Source, Sources, SourcesContent, SourcesTrigger } from "./sources.js";
export type { SourcesTranslations, SourcesTriggerProps } from "./sources.js";

// What a Task offers a screen, as a list it asks for, edits and dismisses.
export { useTask } from "./use-task.js";
export type { TaskList, TaskListState, UseTaskOptions } from "./use-task.js";

// An agent in the page is `useAgentChat`, which keeps what it threw. A transport the host builds
// itself — an agent made per request from what the page holds when it is sent — is
// `useTransportChat`, the same hook under it. An agent behind the host's own HTTP route is `useChat`,
// imported from `@ai-sdk/react` — a required peer, so already installed — and not passed through
// here: a name on this barrel is ours or it is not on it.
export { useAgentChat, useTransportChat } from "./agent-chat.js";
export type { AgentChat, AgentChatOptions } from "./agent-chat.js";
// A chat is kept as the AI SDK keeps one — the `UIMessage[]` of an id — through the host's `load`
// and `save`, which the chat hooks take. `useKeptChat` is the same for a transcript the host draws
// from messages of its own, not `useChat`'s.
export { useKeptChat } from "./kept-chat.js";
export type { KeepPart, KeptChat, KeptChatOptions, KeptChatSchemas, KeptState } from "./kept-chat.js";
