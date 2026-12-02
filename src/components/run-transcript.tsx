"use client";

import { CheckIcon, CircleIcon, ListChecksIcon, MessageCircleQuestionIcon } from "lucide-react";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Loader } from "@/components/ai-elements/loader";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Task, TaskContent, TaskItem, TaskTrigger } from "@/components/ai-elements/task";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { toDisplay, type DisplayItem, type DisplayPlan } from "@/runs/display";
import { isFinalStatus, type RunEvent, type RunStatus } from "@/runs/types";

/** A short label for a tool call: its name, and the query or page it is about. */
function toolTitle(name: string, input: unknown): string {
  const fields = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const detail = [fields.query, fields.url, fields.file_path, fields.command, fields.pattern].find((value): value is string => typeof value === "string");
  return detail ? `${name}: ${detail.length > 70 ? `${detail.slice(0, 69)}…` : detail}` : name;
}

function PlanTasks({ plan }: { plan: DisplayPlan }) {
  const done = plan.steps.filter((step) => step.done).length;
  return (
    <Task defaultOpen>
      <TaskTrigger title={`Search plan: ${done} of ${plan.steps.length} steps done`}>
        <ListChecksIcon className="size-4" />
        <span className="text-sm">
          Search plan: {done} of {plan.steps.length} steps done
        </span>
      </TaskTrigger>
      <TaskContent>
        {plan.steps.map((step, index) => (
          <TaskItem key={index} className="flex items-center gap-2">
            {step.done ? <CheckIcon className="size-3.5 shrink-0 text-primary" aria-label="done" /> : <CircleIcon className="size-3.5 shrink-0" aria-label="to do" />}
            <span className={step.done ? "line-through" : "text-foreground"}>{step.text}</span>
          </TaskItem>
        ))}
      </TaskContent>
    </Task>
  );
}

function DisplayEntry({ item, plan, streaming }: { item: DisplayItem; plan: DisplayPlan | null; streaming: boolean }) {
  switch (item.kind) {
    case "message":
      return (
        <Message from="assistant">
          <MessageContent>
            <MessageResponse>{item.text}</MessageResponse>
          </MessageContent>
        </Message>
      );
    case "reasoning":
      return (
        <Reasoning isStreaming={streaming} defaultOpen={streaming}>
          <ReasoningTrigger />
          <ReasoningContent>{item.text}</ReasoningContent>
        </Reasoning>
      );
    case "tool":
      return (
        <Tool>
          <ToolHeader title={toolTitle(item.name, item.input)} state={item.state} />
          <ToolContent>
            {item.input !== null && item.input !== undefined && <ToolInput input={item.input} />}
            <ToolOutput output={item.output} truncated={item.truncated} isError={item.state === "error"} />
          </ToolContent>
        </Tool>
      );
    case "plan":
      return plan ? <PlanTasks plan={plan} /> : null;
    case "question":
      return (
        <div className="space-y-2">
          <Message from="assistant">
            <MessageContent>
              <p className="flex items-center gap-2 font-medium">
                <MessageCircleQuestionIcon className="size-4 text-primary" />
                {item.text}
              </p>
              {item.options.length > 0 && <p className="text-muted-foreground">Options: {item.options.join(", ")}</p>}
              {item.answer === null && <p className="text-muted-foreground">No answer yet.</p>}
            </MessageContent>
          </Message>
          {item.answer !== null && (
            <Message from="user">
              <MessageContent>
                <MessageResponse>{item.answer}</MessageResponse>
              </MessageContent>
            </Message>
          )}
        </div>
      );
    case "answer":
      return (
        <Message from="user">
          <MessageContent>
            <MessageResponse>{item.text}</MessageResponse>
          </MessageContent>
        </Message>
      );
    case "status":
      return (
        <p className="text-center text-xs text-muted-foreground">
          {item.state}
          {item.message ? `: ${item.message}` : ""}
        </p>
      );
  }
}

/** What an agent run said and did, as a conversation that follows the newest entry (text, reasoning, tool calls with their results, plan, questions). */
export function RunTranscript({ events, status, startingLabel, className = "h-96" }: { events: RunEvent[]; status: RunStatus; startingLabel: string; className?: string }) {
  const finished = isFinalStatus(status);
  const { items, plan } = toDisplay(events, { finished });
  const lastReasoning = items.findLastIndex((item) => item.kind === "reasoning");
  return (
    <Conversation className={`${className} rounded-lg border`}>
      <ConversationContent className="gap-4">
        {items.length === 0 ? (
          <ConversationEmptyState title={finished ? "Nothing was recorded" : startingLabel} description="">
            {!finished && <Loader />}
          </ConversationEmptyState>
        ) : (
          items.map((item, index) => (
            <DisplayEntry key={item.key} item={item} plan={plan} streaming={status === "running" && index === lastReasoning && index === items.length - 1} />
          ))
        )}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}
