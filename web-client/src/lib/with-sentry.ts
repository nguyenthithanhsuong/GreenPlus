import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { AppError } from "../../backend/core/errors";

type Handler<TRequest extends Request, TContext> = (
  request: TRequest,
  context: TContext,
) => Promise<Response>;

export function withSentry<
  TRequest extends Request,
  TContext = { params: Promise<Record<string, string>> },
>(handler: Handler<TRequest, TContext>): Handler<TRequest, TContext> {
  const sanitizeResponse=(response:Response):Response => response.status>=500 ? NextResponse.json({error:"Lỗi máy chủ. Vui lòng thử lại sau."},{status:response.status,headers:{"Cache-Control":"no-store"}}) : response;
  return async (request: TRequest, context: TContext): Promise<Response> => {
    try {
      return sanitizeResponse(await handler(request, context));
    } catch (error) {
      if (!(error instanceof AppError) || error.statusCode >= 500) {
        // Do not attach database/provider exception text (may contain PII).
        Sentry.captureException(new Error("API_INTERNAL_FAILURE"));
      }

      if (error instanceof AppError) {
        return NextResponse.json(
          { error: error.statusCode >= 500 ? "Lỗi máy chủ. Vui lòng thử lại sau." : error.message },
          { status: error.statusCode },
        );
      }

      return NextResponse.json(
        { error: "Lỗi máy chủ. Vui lòng thử lại sau." },
        { status: 500 },
      );
    }
  };
}
