export function parseVnpayNotification(
  payload: Record<string, unknown>,
  options: { env?: NodeJS.ProcessEnv; expectedReference: string; expectedAmount: number },
): {
  provider: 'vnpay';
  reference: string;
  amount: number;
  transactionId: string;
  success: boolean;
  eventKey: string;
  code: string;
  status: string;
};
