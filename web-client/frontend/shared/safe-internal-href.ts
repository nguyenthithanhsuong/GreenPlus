const INTERNAL_BASE_URL = "https://greenplus.invalid";
const ENCODED_PATH_SEPARATOR_PATTERN = /%(?:25)*(?:2f|5c)/i;

export function getSafeInternalHref(
  candidate: string | undefined,
  fallback: string,
): string {
  if (!candidate) {
    return fallback;
  }

  const value = candidate.trim();
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f]/.test(value)
  ) {
    return fallback;
  }

  try {
    const url = new URL(value, INTERNAL_BASE_URL);
    if (
      url.origin !== INTERNAL_BASE_URL ||
      ENCODED_PATH_SEPARATOR_PATTERN.test(url.pathname)
    ) {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
