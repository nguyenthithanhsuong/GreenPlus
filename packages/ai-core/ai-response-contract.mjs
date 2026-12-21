const retrievalModes = new Set(["retrieval", "rag_serverless", "rag_local", "hybrid_rag_llm"]);
const handoffModes = new Set(["no_verified_match", "no_verified_knowledge"]);
const forecastAlerts = new Set(["low_stock", "near_expiry", "overstock"]);

const record = (value) => value && typeof value === "object" && !Array.isArray(value);
const string = (value, max) => typeof value === "string" && value.length <= max && Boolean(value.trim());
const number = (value, min, max = Number.MAX_SAFE_INTEGER) =>
  Number.isFinite(value) && value >= min && value <= max;
const strings = (value, count, length) => Array.isArray(value) &&
  value.length <= count && value.every((item) => string(item, length));
const day = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(Date.parse(value)).toJSON()?.slice(0, 10) === value;

export function validChatResponse(data, payload) {
  if (!record(data) || !string(data.answer, 6000) || !strings(data.sources, 3, 100) ||
      !number(data.confidence, 0, 1) || data.level !== (payload.level ?? "low") ||
      typeof data.handoff !== "boolean" ||
      (data.degraded !== undefined && typeof data.degraded !== "boolean")) return false;
  if (handoffModes.has(data.mode)) return data.handoff && data.sources.length === 0;
  if (data.mode === "smalltalk") return !data.handoff && data.sources.length === 0;
  if (!retrievalModes.has(data.mode) || data.handoff || !data.sources.length ||
      new Set(data.sources).size !== data.sources.length) return false;
  const approved = Array.isArray(payload.knowledge) ? payload.knowledge : [];
  if (!data.sources.every((id) => approved.some((entry) => entry?.id === id))) return false;
  if (data.mode === "hybrid_rag_llm" && (payload.level !== "high" || data.degraded === true)) return false;
  if (["rag_serverless", "rag_local"].includes(data.mode) && payload.level !== "medium") return false;
  return data.sources.length === 1 && approved.some((entry) => entry?.id === data.sources[0] &&
    typeof entry.answer === "string" && entry.answer.trim() === data.answer.trim());
}

function validForecast(data, payload) {
  if (data.store_id !== payload.store_id || data.status !== "estimated" || !day(data.as_of) ||
      (payload.as_of && data.as_of !== payload.as_of) ||
      data.horizon !== (payload.horizon ?? 14) || !Array.isArray(payload.items) ||
      !Array.isArray(data.items) || data.items.length !== payload.items.length) return false;
  const key = (row) => `${row.product_id}:${row.batch_id ?? ""}`;
  const expected = new Map(payload.items.map((item) => [key(item), item]));
  return data.items.every((row) => {
    if (!record(row)) return false;
    const rowKey = key(row);
    const source = expected.get(rowKey);
    expected.delete(rowKey);
    return source && row.store_id === payload.store_id && row.name === source.name &&
      row.available === source.available && number(row.predicted_daily_units, 0) &&
      number(row.predicted_14d_units, 0) && (row.stockout_date === null || day(row.stockout_date)) &&
      (row.days_to_expiry === null || Number.isInteger(row.days_to_expiry)) &&
      Number.isSafeInteger(row.training_days) && number(row.training_days, 0) &&
      (row.validation_mae === null || number(row.validation_mae, 0)) &&
      ["low", "medium", "high"].includes(row.confidence) && string(row.model_version, 100) &&
      strings(row.alerts, 3, 30) && row.alerts.every((alert) => forecastAlerts.has(alert));
  });
}

function validPromotion(data, payload) {
  if (!string(data.reason, 1000) || typeof data.eligible !== "boolean") return false;
  if (!data.eligible) return true;
  const starts = Date.parse(data.suggested_start_at);
  const ends = Date.parse(data.suggested_end_at);
  const maxDays = Math.min(7, payload.expiry_days ?? 7);
  const now = Date.now();
  return data.store_id === payload.store_id && data.product_id === payload.product_id &&
    data.batch_id === (payload.batch_id ?? null) && payload.available > 0 && maxDays > 0 &&
    data.approval_required === true && number(data.suggested_discount_pct, 1, 25) &&
    number(data.expected_sell_through, 0, 100) && string(data.model_version, 100) &&
    data.confidence === payload.confidence && Number.isFinite(starts) && Number.isFinite(ends) &&
    Math.abs(starts - now) <= 5 * 60_000 && ends > now && ends > starts &&
    ends - starts <= maxDays * 86400000;
}

export function validAiResponse(operation, data, payload) {
  if (!record(data)) return false;
  switch (operation) {
    case "chat": return validChatResponse(data, payload);
    case "forecast": return validForecast(data, payload);
    case "promotion": return validPromotion(data, payload);
    case "complaints":
      return data.mode === "transparent_rules" && data.requires_human_review === true &&
        ["safety", "delivery", "quality", "payment", "order", "other"].includes(data.category) &&
        ["normal", "medium", "high"].includes(data.priority) && number(data.confidence, 0, 1) &&
        strings(data.signals, 20, 100);
    case "recipes":
      return data.mode === "curated_recipe_matching" && string(data.notice, 1000) &&
        strings(data.restrictions, 10, 100) && Array.isArray(data.recipes) && data.recipes.length <= 10 &&
        data.recipes.every((recipe) => record(recipe) && string(recipe.name, 200) &&
          recipe.mode === "curated_recipe_matching" && recipe.servings === payload.servings &&
          strings(recipe.ingredients, 40, 200) && recipe.ingredients.length > 0 &&
          strings(recipe.steps, 30, 800) && recipe.steps.length > 0 &&
          strings(recipe.matched_ingredients, 40, 200) && strings(recipe.missing_ingredients, 40, 200) &&
          number(recipe.match_ratio, 0, 1));
    default: return false;
  }
}
