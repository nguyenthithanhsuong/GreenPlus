import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { resolveTenantScope } from "../../backend/core/tenant-request";
import { runTenantScope } from "../../backend/core/tenant-store";
import { extractAdminToken, extractExplicitStoreId } from "../../backend/core/portal-tenant-db";
import { AppError } from "../../backend/core/errors";

type Handler<TRequest extends Request, TContext> = (
  request: TRequest,
  context: TContext,
) => Promise<Response>;

export function withSentry<
  TRequest extends Request,
  TContext = { params: Promise<Record<string, string>> },
>(
  handler: Handler<TRequest, TContext>,
  options: { publicRoute?: boolean } = {},
): Handler<TRequest, TContext> {
  const sanitizeResponse = async (response: Response): Promise<Response> => {
    if (response.status < 500) return response;
    if (response.status === 501) {
      const body = await response.clone().json().catch(() => null);
      if (body?.code === "PAYMENT_NOT_IMPLEMENTED") return NextResponse.json({
        error: "Chức năng xác nhận thanh toán chưa được tích hợp. Không có giao dịch nào được xác nhận.",
        code: "PAYMENT_NOT_IMPLEMENTED",
      }, { status: 501, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Lỗi máy chủ. Vui lòng thử lại sau." }, { status: response.status, headers: { "Cache-Control": "no-store" } });
  };
  return async (request: TRequest, context: TContext): Promise<Response> => {
    try {
      // This wraps all legacy service-role repository calls in an authenticated,
      // request-local tenant boundary. The DB receives store_id filters.
      if (options.publicRoute) return sanitizeResponse(await handler(request, context));
      const scope = await resolveTenantScope(request);
      const sessionToken = extractAdminToken(request);
      const explicitStore = extractExplicitStoreId(request);
      const storeId = scope ? scope.storeIds[0] : explicitStore;
      return sanitizeResponse(
        await runTenantScope(scope, () => handler(request, context), {
          sessionToken,
          storeId,
          isPlatformAdmin: scope === null,
        }),
      );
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
