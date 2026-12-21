import { AppError } from "../../core/errors";
import { supabaseServer } from "../../core/supabase";
import type { LoyaltyAwardInput,LoyaltyAwardResult } from "./loyalty.types";
export class LoyaltyService {
 async awardPoints(input:LoyaltyAwardInput):Promise<LoyaltyAwardResult> {
  const {data,error}=await supabaseServer.rpc("gp_award_loyalty",{p_order:input.orderId,p_user:input.userId,p_store:input.storeId});
  if(error || !data) throw new AppError("Order not eligible or loyalty unavailable",409);
  return data as LoyaltyAwardResult;
 }
}
export const loyaltyService = new LoyaltyService();
