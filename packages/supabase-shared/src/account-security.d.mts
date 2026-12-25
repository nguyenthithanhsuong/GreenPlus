import type { SupabaseClient } from '@supabase/supabase-js';
export function tokenHash(token:string):string;
export function normalizeLoginEmail(value:unknown):string;
export function consumeLoginAttempt(db:SupabaseClient,email:string):Promise<void>;
export function registerSession(db:SupabaseClient,token:string,userId:string,portal:'admin'|'client'|'shipper',ttlSeconds:number):Promise<void>;
export function sessionIsActive(db:SupabaseClient,token:string,userId:string,portal?:'admin'|'client'|'shipper'):Promise<boolean>;
export function revokeSession(db:SupabaseClient,token:string):Promise<void>;
export function cookieToken(request:Request,name:string):string;
export function customerSessionToken(request:Request):string;
