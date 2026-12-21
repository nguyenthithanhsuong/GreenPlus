import type { Coordinates } from './shipping-fee.mjs';
type Candidate = { user_id: string; available: boolean; active_deliveries: number; position: unknown };
type Dispatch = { pickup: Coordinates | null; items: Candidate[] };
export type RankedRoute = { id: string; meters: number; seconds: number; expiresAt: number };
export function rankDispatchCandidates(data: Dispatch, refresh: () => Promise<Dispatch>, options?: {
  route?: (origin: Coordinates, destination: Coordinates) => Promise<{meters:number;seconds:number}>;
  now?: () => number;
}): Promise<{status:string;routes:RankedRoute[];matched?:number;considered?:number}>;
