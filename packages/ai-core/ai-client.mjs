import { callServerlessAi } from "./serverless-ai.mjs";
import { canonicalBridgeHeaders } from "../supabase-shared/src/canonical-client.mjs";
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
  const parsed = new URL(configured);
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
  return process.env.GREENPLUS_AI_RUNTIME === "serverless" ||
    (Boolean(process.env.VERCEL) && !process.env.GREENPLUS_AI_SERVICE_URL);
}

export async function callAiService(operation, payload, options = {}) {
  if (!PATHS.has(operation)) throw new TypeError("Unknown AI operation");
  // Serverless mode runs inside the already-authorized Next.js server route.
  // In Vercel the no-Docker mode is the default unless explicitly overridden.
  if (isServerlessAiRuntime())
    return callServerlessAi(operation, payload, options);
  const { base, secret, bridge } = aiServiceEndpoint();
  let response;
  try {
    response = await fetch(new URL(`v1/${operation}`, base), {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-AI-Service-Key": secret, ...bridge },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
    });
  } catch {
    throw new AiUnavailableError("Không kết nối được AI Assist");
  }
  if (!response.ok) throw new AiUnavailableError(response.status === 422 ? "Dữ liệu không phù hợp với mô hình AI" : "AI Assist chưa thể xử lý yêu cầu");
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new AiUnavailableError("Phản hồi AI không hợp lệ");
  return data;
}
