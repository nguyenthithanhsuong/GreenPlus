import type {Coordinates} from './shipping-fee.mjs';
export class RoadRoutingError extends Error { readonly status:number; constructor(message:string,status?:number); }
export function roadDistanceMeters(origin:Coordinates|null|undefined,destination:Coordinates,options?:{endpoint?:string;fetcher?:typeof fetch;timeoutMs?:number}):Promise<number>;
export function roadTripMetrics(origin:Coordinates,destination:Coordinates,options?:{endpoint?:string;fetcher?:typeof fetch;timeoutMs?:number}):Promise<{meters:number;seconds:number}>;
export function roadRoute(points:Coordinates[],options?:{endpoint?:string;fetcher?:typeof fetch;timeoutMs?:number}):Promise<{meters:number;seconds:number;points:{lat:number;lng:number}[]}>;
