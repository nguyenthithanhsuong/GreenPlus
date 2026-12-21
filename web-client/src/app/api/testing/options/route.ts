import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import {AppError} from "../../../../../backend/core/errors";
import { testingOptionsFacade } from "../../../../../backend/modules/testing/facades/testing-options.facade";

const handlerGET = withSentry(async () => {
  if (process.env.NODE_ENV === "production" || process.env.GREENPLUS_ENABLE_TEST_OPTIONS !== "true") return NextResponse.json({error:"Not found"},{status:404});
  try {
    const options = await testingOptionsFacade.getAllOptions();
    return NextResponse.json(options, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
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
