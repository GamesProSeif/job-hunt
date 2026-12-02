import { claudeLeadsAgent } from "@/leads/claude-agent";
import { createLeadSearchKind } from "@/leads/lead-search";
import { createRunKindRegistry } from "./registry";

/**
 * Every kind of agent run the app has. To add one, define it with `defineRunKind` and list it here: the scheduler,
 * event store, event stream and `/runs` page work for any kind.
 */
export const runKinds = createRunKindRegistry([createLeadSearchKind(claudeLeadsAgent)]);
