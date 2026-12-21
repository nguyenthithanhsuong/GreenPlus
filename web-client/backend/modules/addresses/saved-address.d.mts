import type {SupabaseClient} from '@supabase/supabase-js';
export function readOwnedAddress(db:SupabaseClient,userId:string,id:unknown):Promise<{address:string;latitude:number;longitude:number}>;
