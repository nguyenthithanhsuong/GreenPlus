import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { complaintManagementFacade } from "../../../../backend/modules/complaints/facade/complaint-management.facade";

const getHandler = async () => {
  const items = await complaintManagementFacade.listComplaints();

  return NextResponse.json(
    {
      items,
      total: items.length,
    },
    { status: 200 },
  );
};

const handlerGET = withSentry(getHandler as Parameters<typeof withSentry>[0]);

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
