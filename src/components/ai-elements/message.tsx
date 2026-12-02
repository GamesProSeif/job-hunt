"use client";

// AI Elements `message` (https://registry.ai-sdk.dev/message.json), installed as source and trimmed: no `ai` types, no
// branches, attachments or actions (no chat input here), and the response is plain text instead of Streamdown markdown.

import { cn } from "@/lib/utils";
import type { ComponentProps, HTMLAttributes } from "react";

/** Who a message is from; agent runs only show the agent's words and the user's answers. */
export type MessageRole = "user" | "assistant";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: MessageRole;
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn("group flex w-full max-w-[95%] flex-col gap-2", from === "user" ? "is-user ml-auto justify-end" : "is-assistant", className)}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({ children, className, ...props }: MessageContentProps) => (
  <div
    className={cn(
      "flex w-fit max-w-full min-w-0 flex-col gap-2 overflow-hidden text-sm",
      "group-[.is-user]:ml-auto group-[.is-user]:rounded-lg group-[.is-user]:bg-secondary group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-foreground",
      "group-[.is-assistant]:text-foreground",
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

export type MessageResponseProps = ComponentProps<"div">;

export const MessageResponse = ({ className, ...props }: MessageResponseProps) => (
  <div className={cn("size-full break-words whitespace-pre-wrap", className)} {...props} />
);
