export type DeliveryFix = { latitude: number; longitude: number; accuracy: number; capturedAt: string };
export type DeliveryPosition = { latitude: number; longitude: number; accuracy_m: number; captured_at: string; recorded_at: string };
export const maxFixAgeMs: number;
export const maxVisibleAgeMs: number;
export function validDeliveryFix(fix: unknown, now?: number): fix is DeliveryFix;
export function freshDeliveryPosition(row: unknown, now?: number): row is DeliveryPosition;
