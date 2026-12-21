import { serverlessChat } from "./serverless-ai.mjs";
import { callAiService, AiUnavailableError } from "./ai-client.mjs";
import { validChatResponse } from "./ai-response-contract.mjs";

export async function runChat(payload, { remote = callAiService } = {}) {
  if (payload.level === "low") return { ...await serverlessChat(payload), runtime: "local", effectiveLevel: "low" };
  try {
    const data = await remote("chat", payload, { timeoutMs: 14000 });
    if (!validChatResponse(data, payload)) throw new AiUnavailableError();
    const effectiveLevel = data.mode === "hybrid_rag_llm" ? "high" :
      ["rag_local", "rag_serverless"].includes(data.mode) ? "medium" : "low";
    return { ...data, effectiveLevel };
  } catch (error) {
    if (!(error instanceof AiUnavailableError)) throw error;
    const fallback = await serverlessChat({ ...payload, level: "low" });
    return { ...fallback, degraded: true, level: payload.level, runtime: "local", effectiveLevel: "low" };
  }
}
