import { AppError } from "../../core/errors";

export type ParsedQrPayload = {
  productId: string;
  batchId: string;
  checksum: string | null;
  version: string | null;
};

export interface QrParseStrategy {
  parse(rawQr: string): ParsedQrPayload;
}

class QueryStringQrParseStrategy implements QrParseStrategy {
  parse(rawQr: string): ParsedQrPayload {
    const normalized = rawQr.replace(/;/g, "&").trim();
    const params = new URLSearchParams(normalized);
    const productId = params.get("product_id")?.trim() ?? "";
    const batchId = params.get("batch_id")?.trim() ?? "";

    if (rawQr.length > 2048 || !productId || !batchId || ["product_id", "batch_id", "checksum", "v"].some(k => params.getAll(k).length > 1)) {
      throw new AppError("QR code must contain product_id and batch_id", 400);
    }

    return { productId, batchId, checksum:params.get("checksum"), version:params.get("v") };
  }
}

export function createQrParseStrategy(): QrParseStrategy {
  return new QueryStringQrParseStrategy();
}
