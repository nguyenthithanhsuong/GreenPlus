import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import {AppError} from "../../../../../../backend/core/errors";
import { traceabilityFacade } from "../../../../../../backend/modules/traceability/facades/traceability.facade";
import { logger } from "@/lib/logger";

type Params = {
  params: Promise<{
    batchId: string;
  }>;
};

const handlerGET = withSentry(async (_: Request, context: Params) => {
  const { batchId } = await context.params;
  const normalizedBatchId = decodeURIComponent(batchId ?? "").trim();

  logger.info("Get batch origin attempt", { batchId: normalizedBatchId });

  if (!normalizedBatchId) {
    logger.error("Get batch origin failed - missing batchId");
    return NextResponse.json({ error: "batchId is required" }, { status: 400 });
  }

  try {
    const start = Date.now();
    const result = await traceabilityFacade.getBatchOrigin(normalizedBatchId);

    logger.info("Get batch origin success", {
      batchId: normalizedBatchId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Get batch origin failed", {
        batchId: normalizedBatchId,
        message: error.message,
      });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    throw error;
  }
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
