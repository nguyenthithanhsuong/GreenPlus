import { callServerlessAi } from "./serverless-ai.mjs";
import { canonicalBridgeHeaders } from "../supabase-shared/src/canonical-client.mjs";
import { validAiResponse } from "./ai-response-contract.mjs";
import { readBoundedJson } from "./response.mjs";
const PATHS = new Set(["forecast", "promotion", "chat", "recipes", "complaints"]);

export class AiUnavailableError extends Error {
  constructor(message = "AI Assist chưa sẵn sàng") {
    super(message);
    this.status = 503;
  }
}

export function aiServiceEndpoint() {
  const configured = process.env.GREENPLUS_AI_SERVICE_URL?.trim();
  const secret = process.env.GREENPLUS_AI_SERVICE_KEY?.trim();
  if (!configured || !secret || Buffer.byteLength(secret) < 32)
    throw new AiUnavailableError("AI Assist chưa được cấu hình đủ thông tin máy chủ");
  let parsed;
  try { parsed = new URL(configured); }
  catch { throw new AiUnavailableError(); }
  const loopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  const docker = parsed.hostname === "ai-assist" && process.env.GREENPLUS_AI_DOCKER_INTERNAL === "true";
  const basePath = parsed.pathname.replace(/\/$/, "");
  if (parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && (loopback || docker))))
    throw new AiUnavailableError("Đường dẫn AI Assist không an toàn");
  if (process.env.VERCEL === "1" && (parsed.protocol !== "https:" || loopback || docker))
    throw new AiUnavailableError("Vercel yêu cầu GREENPLUS_AI_SERVICE_URL qua HTTPS");
  return { base: new URL(parsed.origin + (basePath ? basePath + "/" : "/")), secret, bridge: canonicalBridgeHeaders() };
}

export function isServerlessAiRuntime() {
  const runtime = process.env.GREENPLUS_AI_RUNTIME?.trim();
  if (runtime === "serverless") return true;
  if (runtime === "docker") return false;
  if (runtime) throw new AiUnavailableError();
  return process.env.VERCEL === "1" && !process.env.GREENPLUS_AI_SERVICE_URL?.trim();
}

export async function callAiService(operation, payload, options = {}) {
  if (!PATHS.has(operation)) throw new TypeError("Unknown AI operation");
  if (isServerlessAiRuntime()) {
    const data = await callServerlessAi(operation, payload, options);
    if (!validAiResponse(operation, data, payload)) throw new AiUnavailableError();
    return { ...data, runtime: "serverless" };
  }
  const { base, secret, bridge } = aiServiceEndpoint();
  try {
    const response = await fetch(new URL(`v1/${operation}`, base), {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-AI-Service-Key": secret, ...bridge },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new AiUnavailableError();
    }
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      void response.body?.cancel().catch(() => {});
      throw new AiUnavailableError();
    }
    const data = await readBoundedJson(
      { method: "GET", headers: response.headers, body: response.body },
      { maxBytes: 512_000 },
    );
    if (!validAiResponse(operation, data, payload)) throw new AiUnavailableError();
    return { ...data, runtime: "fastapi" };
  } catch {
    throw new AiUnavailableError();
  }
}
