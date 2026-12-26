import { NextResponse } from "next/server";
import { z } from "zod";
import {
  aiAnswer,
  aiAssistant,
  aiLearningCoach,
  isAiConfigured,
  type AiAssistantHistoryMessage,
} from "@/lib/ai";
import { requireApiUser, readJsonBody } from "@/lib/api";
import {
  buildAssistantCatalog,
  extractUrlFromMessage,
  isSaveRequest,
  localAssistantReply,
  rankItemsByTopic,
  searchWebDetailed,
} from "@/lib/assistant";
import {
  buildLearningPlan,
  buildLearningSearchQuery,
  composeLearningReply,
  matchItemsForTopic,
} from "@/lib/coach";
import { errorResponse } from "@/lib/errors";
import { listAccessibleItems } from "@/lib/items";
import {
  composeLocalAnswer,
  questionTokens,
  retrieveKnowledge,
  sanitizeAnswerCitations,
  type KnowledgeResult,
} from "@/lib/knowledge";
import { saveLink } from "@/lib/processor";
import type {
  AssistantCoachPlan,
  AssistantResponse,
  Item,
  WebPick,
  WebSearchProvider,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const historySchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(1200),
});

const chatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Type a question or paste a link to save.")
    .max(2000, "Keep messages under 2,000 characters."),
  history: z.array(historySchema).max(12).optional(),
});

function shortTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length <= 80 ? clean : `${clean.slice(0, 79).trimEnd()}…`;
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = chatSchema.parse(await readJsonBody(request));
    const message = body.message;
    const items = listAccessibleItems(user.id);
    const history: AiAssistantHistoryMessage[] = (body.history ?? []).map((entry) => ({
      role: entry.role,
      content: entry.content,
    }));

    // Saving a URL straight from chat.
    const url = extractUrlFromMessage(message);
    if (isSaveRequest(message, url) && url) {
      const { item, alreadyExists } = await saveLink({ userId: user.id, rawUrl: url });
      const response: AssistantResponse = {
        reply: alreadyExists
          ? `Already in your library: “${shortTitle(item.title)}”.`
          : `Saved “${shortTitle(item.title)}” to your library.`,
        items: [item],
        picks: [],
        suggestions: ["Summarize this", "Find more like this", "What should I watch next?"],
        mode: "local",
        saved: true,
        intent: "save",
      };
      return NextResponse.json({ response });
    }

    const local = localAssistantReply(message, items);

    // Learning check-in: "I want to improve my knowledge in UI design".
    if (local.intent === "learn") {
      const topic = local.topic;
      if (!topic) {
        const response: AssistantResponse = {
          reply:
            "Tell me the subject or skill you want to improve — for example, “I want to improve my knowledge in UI design”.",
          items: [],
          picks: [],
          suggestions: [
            "I want to improve my knowledge in UI design",
            "Help me learn web development",
            "What should I learn next about data science?",
          ],
          mode: "local",
          intent: "learn",
        };
        return NextResponse.json({ response });
      }

      const plan = buildLearningPlan(topic, items);
      const ranked = matchItemsForTopic(items, topic);
      const matched = ranked.slice(0, 4).map((entry) => entry.item);

      // Saved documents can hold the user's own study notes too.
      let fileKnowledge: KnowledgeResult = { passages: [], sources: [] };
      try {
        fileKnowledge = await retrieveKnowledge(user.id, topic, {
          maxPassages: 4,
          maxPerSource: 1,
          waitMs: 1200,
        });
      } catch (error) {
        console.warn("[assistant] Learning file lookup skipped:", (error as Error).message);
      }
      // Learning check-ins show saved notes as the coach card and matched items
      // as cards; only uploaded study documents need source cards here.
      const sources = fileKnowledge.sources
        .filter((source) => source.kind === "file")
        .slice(0, 2);

      // Optional extra reading. Google is used only when the operator configured
      // a Programmable Search key + engine id; otherwise public DuckDuckGo.
      const web = await searchWebDetailed(buildLearningSearchQuery(topic), 4);
      const picks: WebPick[] = web.picks;
      const webProvider: WebSearchProvider | undefined =
        web.provider === "none" ? undefined : web.provider;

      const topicSuggestions = [
        `Find ${topic} in my library`,
        `Premium picks for ${topic}`,
        "What should I watch next?",
      ].map((suggestion) => suggestion.slice(0, 48));

      let coach: AssistantCoachPlan = plan;
      let response: AssistantResponse = {
        reply: composeLearningReply(plan),
        items: matched,
        picks,
        suggestions: topicSuggestions,
        mode: "local",
        intent: "learn",
        sources,
        coach,
        ...(webProvider ? { webProvider } : {}),
      };

      if (isAiConfigured()) {
        try {
          const ai = await aiLearningCoach({
            topic: plan.topic,
            message,
            history,
            items: ranked.slice(0, 10).map(({ item }) => ({
              id: item.id,
              title: item.title,
              kind: item.kind,
              summary: (item.summary ?? item.description ?? "").replace(/\s+/g, " ").slice(0, 500),
              keywords: item.keywords.slice(0, 8),
              keyPoints: item.keyPoints.slice(0, 5).map((point) => point.slice(0, 240)),
              note: item.note ? item.note.replace(/\s+/g, " ").slice(0, 800) : null,
            })),
            filePassages: fileKnowledge.passages.slice(0, 3).map((passage) => ({
              title: passage.kind === "file" ? passage.title : `Saved link: ${passage.title}`,
              content: passage.content.slice(0, 1500),
            })),
            picks: picks.map((pick) => ({
              title: pick.title,
              url: pick.url,
              snippet: pick.snippet,
            })),
            baseline: {
              level: plan.levelLabel,
              snapshot: plan.snapshot,
              coveredAreas: plan.coveredAreas,
              gapAreas: plan.gapAreas,
              nextSteps: plan.nextSteps,
            },
          });

          const byId = new Map(items.map((item) => [item.id, item]));
          const aiItems = ai.itemIds
            .map((id) => byId.get(id))
            .filter((item): item is Item => Boolean(item));

          coach = {
            ...plan,
            snapshot: ai.snapshot || plan.snapshot,
            strengths: ai.strengths.length > 0 ? ai.strengths : plan.strengths,
            gaps: ai.gaps.length > 0 ? ai.gaps : plan.gaps,
            nextSteps: ai.nextSteps.length > 0 ? ai.nextSteps : plan.nextSteps,
          };
          response = {
            ...response,
            reply: ai.reply,
            items: aiItems.length > 0 ? aiItems.slice(0, 4) : matched,
            suggestions: ai.suggestions.length > 0 ? ai.suggestions : topicSuggestions,
            mode: "ai",
            coach,
          };
        } catch (error) {
          console.warn(
            "[assistant] AI learning coach failed, using the local plan:",
            (error as Error).message,
          );
        }
      }

      return NextResponse.json({ response });
    }

    // "Ask Your Nest": grounded Q&A over files + saved links with citations.
    if (local.intent === "ask") {
      const knowledge = await retrieveKnowledge(user.id, message);
      const askTopic = questionTokens(message).join(" ").slice(0, 32).trim();
      const suggestions = [
        askTopic ? `Find links about ${askTopic}` : "Premium picks for focus",
        "What should I watch next?",
        "How do I upload a file?",
      ].map((suggestion) => suggestion.slice(0, 44));

      if (knowledge.passages.length === 0) {
        const response: AssistantResponse = {
          reply: composeLocalAnswer(message, []),
          items: [],
          picks: [],
          suggestions,
          mode: "local",
          intent: "ask",
          sources: [],
        };
        return NextResponse.json({ response });
      }

      let askResponse: AssistantResponse | null = null;
      if (isAiConfigured()) {
        try {
          const ai = await aiAnswer({
            question: message,
            history,
            passages: knowledge.passages,
          });
          const { reply, citedRefs } = sanitizeAnswerCitations(ai.reply, knowledge.passages);
          if (reply) {
            const cited = new Set(citedRefs);
            askResponse = {
              reply,
              items: [],
              picks: [],
              suggestions,
              mode: "ai",
              intent: "ask",
              sources:
                cited.size > 0
                  ? knowledge.sources.filter((source) => cited.has(source.ref))
                  : [],
            };
          }
        } catch (error) {
          console.warn(
            "[assistant] AI answer failed, using the local extractive answer:",
            (error as Error).message,
          );
        }
      }

      if (!askResponse) {
        askResponse = {
          reply: composeLocalAnswer(message, knowledge.passages),
          items: [],
          picks: [],
          suggestions,
          mode: "local",
          intent: "ask",
          sources: knowledge.sources,
        };
      }

      return NextResponse.json({ response: askResponse });
    }

    const topic = local.topic;
    let picks: WebPick[] = [];
    let webProvider: WebSearchProvider | undefined;
    if (local.intent === "discover") {
      const webTopic =
        topic || local.items.find((item) => item.keywords.length > 0)?.keywords[0] || "";
      if (webTopic) {
        const web = await searchWebDetailed(`best ${webTopic} guide`, 4);
        picks = web.picks;
        if (web.provider !== "none") webProvider = web.provider;
      }
      if (picks.length > 0) {
        const matches = topic ? rankItemsByTopic(items, topic) : [];
        if (items.length === 0) {
          local.reply = topic
            ? `No saved links yet. Here are extra web picks for “${topic}”.`
            : "No saved links yet. Here are extra picks from the web.";
        } else if (topic && matches.length === 0) {
          local.reply = `No saved matches for “${topic}” yet — here are extra web picks.`;
        }
      }
    }

    let response: AssistantResponse | null = null;
    if (isAiConfigured()) {
      try {
        const ordered: Item[] = [];
        const seen = new Set<string>();
        const ranked = topic ? rankItemsByTopic(items, topic) : [];
        for (const item of [...local.items, ...ranked, ...items]) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          ordered.push(item);
          if (ordered.length >= 60) break;
        }
        const byId = new Map(items.map((item) => [item.id, item]));
        const ai = await aiAssistant({
          message,
          history,
          catalog: buildAssistantCatalog(ordered),
          picks: picks.map((pick) => ({
            title: pick.title,
            url: pick.url,
            snippet: pick.snippet,
          })),
        });
        const matched = ai.itemIds
          .map((id) => byId.get(id))
          .filter((item): item is Item => Boolean(item));
        response = {
          reply: ai.reply,
          items: matched,
          picks,
          suggestions: ai.suggestions.length > 0 ? ai.suggestions : local.suggestions,
          mode: "ai",
          intent: local.intent,
          ...(webProvider ? { webProvider } : {}),
        };
      } catch (error) {
        console.warn(
          "[assistant] AI reply failed, using the local assistant:",
          (error as Error).message,
        );
      }
    }

    if (!response) {
      response = {
        reply: local.reply,
        items: local.items,
        picks,
        suggestions: local.suggestions,
        mode: "local",
        intent: local.intent,
        ...(webProvider ? { webProvider } : {}),
      };
    }

    return NextResponse.json({ response });
  } catch (error) {
    return errorResponse(error);
  }
}
