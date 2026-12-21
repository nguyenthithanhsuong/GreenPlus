export type PhotoCredit = {
  label: string;
  source: string | null;
  license: string | null;
};

function creditUrl(text: string, marker: string, host: string): string | null {
  const value = text.split(marker)[1]?.trim().split(/\s/)[0];
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.hostname === host
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// Preserve normal authored content; only separate the explicit photo-credit suffix.
export function splitPhotoCredits(value: string | null | undefined): {
  body: string;
  credits: PhotoCredit[];
} {
  const text = value?.trim() ?? "";
  const index = text.search(
    /(?:^|\r?\n\s*\r?\n)(?=(?:Nguồn ảnh minh họa:\s*\r?\n)?Ảnh minh họa:)/,
  );
  if (index < 0) return { body: text, credits: [] };
  const suffix = text
    .slice(index)
    .trim()
    .replace(/^Nguồn ảnh minh họa:\s*/, "");
  const blocks = suffix.split(/\r?\n(?=Ảnh minh họa:)/);
  const credits = blocks.map((block) => ({
    label: block
      .split(/\r?\n/)[0]
      .replace(/^Ảnh minh họa:\s*/, "")
      .replace(/, Wikimedia Commons\.$/, ""),
    source: creditUrl(block, "Nguồn:", "commons.wikimedia.org"),
    license: creditUrl(block, "Giấy phép:", "creativecommons.org"),
  }));
  return { body: text.slice(0, index).trim(), credits };
}
