import type {Coordinates} from './shipping-fee.mjs';
export type CheckoutIntentInput={cartItemIds?:string[];productId?:string;quantity?:number;itemNote?:string|null;idempotencyKey?:string;note?:string;expectedTotal?:number};
export function checkoutIntent(input?:CheckoutIntentInput):Record<string,unknown>;
export function routedRequest(intent:Record<string,unknown>,address:Coordinates & {address:string},options?:{preview?:boolean;route?:Record<string,number>|null}):Record<string,unknown>;
export function routeSnapshot(quote:{distance_km:number;distance_kind:string;distance_meters?:number},origin:Coordinates|null):Record<string,number>;
