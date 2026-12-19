import type {SupabaseClient} from '@supabase/supabase-js';
export function enforceTotp(db:SupabaseClient,userId:string,role:string,code?:string):Promise<void>;
export function accountAction(db:SupabaseClient,portal:'admin'|'client'|'shipper',request:Request,action:string,options?:{staffSurface?:'admin'|'manager'|null}):Promise<Response>;
