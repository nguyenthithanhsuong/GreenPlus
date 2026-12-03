import { verifyTraceQr } from "../../../../packages/supabase-shared/src/traceability-integrity.mjs";
import { AppError } from "../../core/errors";
import { createQrParseStrategy } from "./qr-parser.strategy";
import { ProductRow, TraceabilityRepository } from "./traceability.repository";

export type ProductOriginInfo = {
  product_id: string;
  product_name: string;
  image_url: string | null;
  supplier_name: string | null;
  production_location: string | null;
  harvest_date: string;
  expire_date: string;
  certification: string | null;
  batch_number: string;
  integrity_status?: "verified" | "legacy_unverified" | "not_checked";
};

export class TraceabilityService {
  private readonly repository = new TraceabilityRepository();

  private async toOriginInfoFromBatch(batchData: {
    batch_id: string;
    store_id: string | null;
    product_id: string;
    supplier_id: string;
    harvest_date: string;
    expire_date: string;
  }): Promise<ProductOriginInfo> {
    let productData: ProductRow | null = null;

    try {
      productData = await this.repository.findProductById(batchData.product_id);
    } catch (error) {
      throw new AppError(
        error instanceof Error ? error.message : "Failed to load product",
        500,
      );
    }

    if (!productData) {
      throw new AppError("Product not found", 404);
    }

    if (!batchData.store_id || productData.store_id !== batchData.store_id) throw new AppError("Traceability unavailable",404);
    if (productData.status !== "active") {
      throw new AppError("Product is inactive", 400);
    }

    let supplierData: {
      supplier_id: string;
      store_id: string | null;
      name: string;
      address: string;
      certificate: string | null;
    } | null = null;

    try {
      supplierData = await this.repository.findSupplierById(
        batchData.supplier_id,
      );
    } catch (error) {
      throw new AppError(
        error instanceof Error ? error.message : "Failed to load supplier",
        500,
      );
    }

    if (!supplierData || supplierData.store_id !== batchData.store_id) {
      throw new AppError("Supplier not found", 404);
    }

    return {
      product_id: productData.product_id,
      product_name: productData.name,
      image_url: productData.image_url,
      supplier_name: supplierData.name,
      production_location: supplierData.address,
      harvest_date: batchData.harvest_date,
      expire_date: batchData.expire_date,
      certification: supplierData.certificate,
      batch_number: batchData.batch_id,
    };
  }

  async getOriginByQr(rawQr: string): Promise<ProductOriginInfo> {
    const qrPayload = createQrParseStrategy().parse(rawQr);

    let batchData: {
      batch_id: string;
    store_id: string | null;
      product_id: string;
      supplier_id: string;
      harvest_date: string;
      expire_date: string;
    } | null = null;
    try {
      batchData = await this.repository.findBatchById(qrPayload.batchId);
    } catch (error) {
      throw new AppError(
        error instanceof Error ? error.message : "Failed to load batch",
        500,
      );
    }

    if (!batchData) {
      throw new AppError("Batch not found", 404);
    }

    const batch = batchData;
    if (batch.product_id !== qrPayload.productId) {
      throw new AppError("QR product_id does not match batch", 400);
    }

    const integrity=verifyTraceQr(batch,qrPayload.checksum,qrPayload.version);
    if(integrity==="invalid" || (integrity==="legacy_unverified" && process.env.GREENPLUS_REQUIRE_QR_INTEGRITY==="true")) throw new AppError("QR integrity validation failed",400);
    return {...await this.toOriginInfoFromBatch(batch),integrity_status:integrity};
  }

  async getOriginByBatchId(rawBatchId: string): Promise<ProductOriginInfo> {
    const batchId = rawBatchId.trim();
    if (!batchId) {
      throw new AppError("batchId is required", 400);
    }

    let batchData: {
      batch_id: string;
    store_id: string | null;
      product_id: string;
      supplier_id: string;
      harvest_date: string;
      expire_date: string;
    } | null = null;
    try {
      batchData = await this.repository.findBatchById(batchId);
    } catch (error) {
      throw new AppError(
        error instanceof Error ? error.message : "Failed to load batch",
        500,
      );
    }

    if (!batchData) {
      throw new AppError("Batch not found", 404);
    }

    return {...await this.toOriginInfoFromBatch(batchData),integrity_status:"not_checked"};
  }
}
