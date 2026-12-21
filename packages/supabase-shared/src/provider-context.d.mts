import type { Backend } from './backend-provider.mjs';
export function runtimeProviderEnabled(env?:Record<string,string|undefined>):boolean;
export function currentProvider():{provider:Backend;version:number}|undefined;
export function runWithProvider<T>(snapshot:{provider:Backend;version:number},action:()=>T):T;
