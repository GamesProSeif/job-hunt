import { claudeCoverLetterAgent } from "@/cover-letters/claude-cover-letter-agent";
import { createCoverLetterKind } from "@/cover-letters/write-cover-letter";
import { claudeLeadsAgent } from "@/leads/claude-agent";
import { createLeadSearchKind } from "@/leads/lead-search";
import { createAiAtsCheckKind } from "@/tailoring/ai-ats-check";
import { startAiAtsCheck } from "@/tailoring/ai-ats-run";
import { claudeAiAtsAgent } from "@/tailoring/claude-ai-ats-agent";
import { claudeTailorCvAgent } from "@/tailoring/claude-tailor-cv-agent";
import { createTailorCvKind } from "@/tailoring/tailor-cv";
import { claudeSetupExtractionAgent } from "@/setup/claude-setup-extraction-agent";
import { createSetupExtractionKind } from "@/setup/setup-extraction";
import { createRunKindRegistry } from "./registry";

/**
 * Every kind of agent run the app has. To add one, define it with `defineRunKind` and list it here: the scheduler,
 * event store, event stream and `/runs` page work for any kind.
 */
export const runKinds = createRunKindRegistry([
  createLeadSearchKind(claudeLeadsAgent),
  createAiAtsCheckKind(claudeAiAtsAgent),
  // Looked up when a tailoring run saves a version: `ai-ats-run` imports the scheduler, which imports this registry.
  createTailorCvKind(claudeTailorCvAgent, (applicationId) => startAiAtsCheck(applicationId)),
  createCoverLetterKind(claudeCoverLetterAgent),
  createSetupExtractionKind(claudeSetupExtractionAgent),
]);
