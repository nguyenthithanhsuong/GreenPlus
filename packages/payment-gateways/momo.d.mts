export function parseMomoNotification(
  payload: Record<string, unknown>,
  options: { env?: NodeJS.ProcessEnv; expectedReference: string; expectedAmount: number },
): {
  provider: 'momo';
  reference: string;
  amount: number;
  transactionId: string;
  success: boolean;
  eventKey: string;
  code: number;
};
