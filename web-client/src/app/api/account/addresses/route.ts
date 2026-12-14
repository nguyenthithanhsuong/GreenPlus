import { NextResponse } from "next/server";
import { requireCustomerIdentity } from "../../../../../backend/core/request-auth";
import { getSupabaseServer } from "../../../../../backend/core/supabase";
import {
  businessBody,
  businessResponse,
  rpcResult,
  uuid,
  addressInput,
  ok,
} from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import {
  LocationError,
  validCoordinates,
  validStreetAddress,
} from "../../../../../../packages/location/index.mjs";
import { resolveCustomerAddressForSave } from "../../../../../backend/modules/addresses/vn-address-resolver";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireCustomerIdentity(request);
    const items = rpcResult(
      await getSupabaseServer()
        .from("gp_customer_addresses")
        .select("id,label,address,latitude,longitude,is_default,created_at")
        .eq("user_id", user.userId)
        .order("is_default", { ascending: false })
        .order("created_at")
        .limit(20),
    );
    return ok({ items });
  } catch (e) {
    return businessResponse(request, e);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomerIdentity(request);
    const rawBody = (await businessBody(request)) as Record<string, unknown>;
    const input = addressInput(rawBody);
    const provinceHint =
      typeof rawBody.province === "string" ? rawBody.province.trim() : undefined;
    const wardHint =
      typeof rawBody.ward === "string" ? rawBody.ward.trim() : undefined;

    const verified = await resolveCustomerAddressForSave(
      input.p_address,
      { latitude: input.p_lat, longitude: input.p_lon },
      { province: provinceHint, ward: wardHint },
    );

    input.p_address = verified.address;
    input.p_lat = verified.latitude;
    input.p_lon = verified.longitude;

    return ok(
      rpcResult(
        await getSupabaseServer().rpc("gp_write_address", {
          p_user: user.userId,
          p_action: "save",
          ...input,
        }),
      ),
    );
  } catch (e) {
    if (e instanceof LocationError) {
      return NextResponse.json(
        { error: e.message },
        { status: e.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return businessResponse(request, e);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireCustomerIdentity(request);
    const body = (await businessBody(request)) as { id?: unknown };
    const id = uuid(body.id);

    const { data, error } = await getSupabaseServer()
      .from("gp_customer_addresses")
      .select("id,user_id,label,address,latitude,longitude")
      .eq("id", id)
      .eq("user_id", user.userId)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "Không thể cập nhật địa chỉ mặc định." },
        { status: 503 },
      );
    }
    if (!data) {
      return NextResponse.json(
        { error: "Không tìm thấy địa chỉ trong sổ của bạn." },
        { status: 404 },
      );
    }
    if (
      !validCoordinates(Number(data.latitude), Number(data.longitude)) ||
      !validStreetAddress(String(data.address ?? ""))
    ) {
      return NextResponse.json(
        { error: "Địa chỉ này cần được chỉnh sửa và định vị lại trước khi đặt mặc định." },
        { status: 422 },
      );
    }

    return ok(
      rpcResult(
        await getSupabaseServer().rpc("gp_write_address", {
          p_user: user.userId,
          p_id: id,
          p_action: "save",
          p_label: String(data.label),
          p_address: String(data.address),
          p_lat: Number(data.latitude),
          p_lon: Number(data.longitude),
          p_default: true,
        }),
      ),
    );
  } catch (e) {
    return businessResponse(request, e);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireCustomerIdentity(request);
    const body = (await businessBody(request)) as { id?: unknown };
    return ok(
      rpcResult(
        await getSupabaseServer().rpc("gp_write_address", {
          p_user: user.userId,
          p_id: uuid(body.id),
          p_action: "delete",
          p_label: null,
          p_address: null,
          p_lat: null,
          p_lon: null,
          p_default: false,
        }),
      ),
    );
  } catch (e) {
    return businessResponse(request, e);
  }
}
import { getIdentityDb as getSupabaseServer } from "../../../../../backend/core/identity-db";
import { businessBody,businessResponse,rpcResult,uuid,addressInput,ok } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveDeliveryAddress, LocationError } from "../../../../../../packages/location/index.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request){try{const user=await requireCustomerIdentity(request);const items=rpcResult(await getSupabaseServer().from('gp_customer_addresses').select('id,label,address,latitude,longitude,is_default,created_at').eq('user_id',user.userId).order('is_default',{ascending:false}).order('created_at').limit(20));return ok({items});}catch(e){return businessResponse(request,e);}}
export async function POST(request:Request){try{const user=await requireCustomerIdentity(request);const input=addressInput(await businessBody(request));const verified=await resolveDeliveryAddress(input.p_address,{latitude:input.p_lat,longitude:input.p_lon});input.p_lat=verified.latitude;input.p_lon=verified.longitude;return ok(rpcResult(await getSupabaseServer().rpc('gp_write_address',{p_user:user.userId,p_action:'save',...input})));}catch(e){return businessResponse(request,e instanceof LocationError?Object.assign(new Error('INVALID'),{status:422}):e);}}
export async function DELETE(request:Request){try{const user=await requireCustomerIdentity(request);const body=await businessBody(request);return ok(rpcResult(await getSupabaseServer().rpc('gp_write_address',{p_user:user.userId,p_id:uuid(body.id),p_action:'delete',p_label:null,p_address:null,p_lat:null,p_lon:null,p_default:false})));}catch(e){return businessResponse(request,e);}}
