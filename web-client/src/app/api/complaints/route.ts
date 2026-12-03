import { withSentry } from "@/lib/with-sentry";
import { classifyNewComplaint } from "../../../../backend/modules/ai-assist/complaint-classification";
import { NextResponse } from "next/server";
import { complaintFacade } from "../../../../backend/modules/complaints/facades/complaint.facade";
import { ComplaintType } from "../../../../backend/modules/complaints/complaint.types";
import { logger } from "@/lib/logger";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../backend/core/request-auth";

type ComplaintBody = {
  userId?: string;
  user_id?: string;
  orderId?: string;
  order_id?: string;
  type?: ComplaintType;
  description?: string;
};

export const POST = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const body = (await request.json()) as ComplaintBody;

  const userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

  const orderId = body.orderId?.trim() ?? body.order_id?.trim() ?? "";

  const type = body.type;
  const description = body.description?.trim() ?? "";

  logger.info("Submit complaint attempt", {
    userId,
    orderId,
    type,
  });

  if (!userId || !orderId || !type || !description) {
    logger.error("Submit complaint failed - missing required fields", {
      userId,
      orderId,
      type,
    });

    return NextResponse.json(
      {
        error: "userId, orderId, type and description are required",
      },
      { status: 400 },
    );
  }

  const start = Date.now();

  const result = await complaintFacade.submitComplaint({
    userId,
    orderId,
    type,
    description,
  });

  logger.info("Submit complaint success", {
    userId,
    orderId,
    type,
    duration_ms: Date.now() - start,
  });

  let aiClassification:{status:string;requiresHumanReview?:boolean}={status:"unavailable"};
  try{
    aiClassification=await classifyNewComplaint(result.complaintId,orderId,userId,description);
  }catch{
    aiClassification={status:"unavailable"};
  }
  return NextResponse.json({...result,aiClassification}, { status: 201 });
});

export const GET = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const url = new URL(request.url);

  const userId = assertCustomerId(
    url.searchParams.get("userId") ??
      url.searchParams.get("user_id") ??
      undefined,
    identity.userId,
  );

  logger.info("List complaints attempt", { userId });

  if (!userId) {
    logger.error("List complaints failed - missing userId", {
      userId,
    });

    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }

  const start = Date.now();

  const items = await complaintFacade.listComplaintsByUser(userId);

  logger.info("List complaints success", {
    userId,
    count: Array.isArray(items) ? items.length : 0,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ items }, { status: 200 });
});
