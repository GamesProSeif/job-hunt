"use client";

// AI Elements `reasoning` (https://registry.ai-sdk.dev/reasoning.json), installed as source and adapted: React state
// instead of the radix controllable-state hook, base-ui's Collapsible, plain text instead of Streamdown, and a pulse
// instead of Shimmer. Open while streaming; collapses once when the reasoning ends.

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { BrainIcon, ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { createContext, memo, useContext, useEffect, useState } from "react";

type ReasoningContextValue = {
  isStreaming: boolean;
  isOpen: boolean;
};

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

export const useReasoning = () => {
  const context = useContext(ReasoningContext);
  if (!context) throw new Error("Reasoning components must be used within Reasoning");
  return context;
};

export type ReasoningProps = Omit<ComponentProps<typeof Collapsible>, "open" | "defaultOpen" | "onOpenChange"> & {
  isStreaming?: boolean;
  defaultOpen?: boolean;
};

const AUTO_CLOSE_DELAY = 1000;

export const Reasoning = memo(({ className, isStreaming = false, defaultOpen = true, children, ...props }: ReasoningProps) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [hasAutoClosed, setHasAutoClosed] = useState(false);

  // Close once, shortly after streaming ends, so the reader sees what was thought first.
  useEffect(() => {
    if (defaultOpen && !isStreaming && isOpen && !hasAutoClosed) {
      const timer = setTimeout(() => {
        setIsOpen(false);
        setHasAutoClosed(true);
      }, AUTO_CLOSE_DELAY);
      return () => clearTimeout(timer);
    }
  }, [isStreaming, isOpen, defaultOpen, hasAutoClosed]);

  return (
    <ReasoningContext.Provider value={{ isStreaming, isOpen }}>
      <Collapsible className={cn("not-prose", className)} onOpenChange={setIsOpen} open={isOpen} {...props}>
        {children}
      </Collapsible>
    </ReasoningContext.Provider>
  );
});

export type ReasoningTriggerProps = ComponentProps<typeof CollapsibleTrigger> & {
  getThinkingMessage?: (isStreaming: boolean) => ReactNode;
};

const defaultGetThinkingMessage = (isStreaming: boolean) =>
  isStreaming ? <span className="animate-pulse">Thinking...</span> : <span>Thought</span>;

export const ReasoningTrigger = memo(({ className, children, getThinkingMessage = defaultGetThinkingMessage, ...props }: ReasoningTriggerProps) => {
  const { isStreaming, isOpen } = useReasoning();
  return (
    <CollapsibleTrigger
      className={cn("flex w-full items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground", className)}
      {...props}
    >
      {children ?? (
        <>
          <BrainIcon className="size-4" />
          {getThinkingMessage(isStreaming)}
          <ChevronDownIcon className={cn("size-4 transition-transform", isOpen ? "rotate-180" : "rotate-0")} />
        </>
      )}
    </CollapsibleTrigger>
  );
});

export type ReasoningContentProps = Omit<ComponentProps<typeof CollapsibleContent>, "children"> & {
  children: string;
};

export const ReasoningContent = memo(({ className, children, ...props }: ReasoningContentProps) => (
  <CollapsibleContent className={cn("mt-2 text-sm break-words whitespace-pre-wrap text-muted-foreground outline-none", className)} {...props}>
    {children}
  </CollapsibleContent>
));

Reasoning.displayName = "Reasoning";
ReasoningTrigger.displayName = "ReasoningTrigger";
ReasoningContent.displayName = "ReasoningContent";
