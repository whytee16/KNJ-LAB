/** Contract of a payment provider (API.md §4). No card data ever passes through our code. */
export type ProviderStatus =
  'pending' | 'succeeded' | 'failed' | 'canceled' | 'refunded' | 'partially_refunded';

export interface VerifiedEvent {
  /** Unique per event at the provider: a repeated delivery has the same id. */
  eventId: string;
  orderId: string;
  providerPaymentId: string;
  status: ProviderStatus;
  amountKzt: number;
}

export interface CreatePaymentInput {
  orderId: string;
  orderNumber: number;
  amountKzt: number;
  /** Shown to the payer; contains the order number only, no names. */
  description: string;
  returnUrl: string;
  webhookUrl: string;
  locale: 'ru' | 'kk';
}

export interface PaymentProvider {
  /** Same as orders.method: lower-case letters, digits, underscore. */
  code: string;
  createPayment(o: CreatePaymentInput): Promise<{ providerPaymentId: string; redirectUrl: string }>;
  /** Null when the signature is wrong. The raw body must be checked, not a re-serialized one. */
  verifyWebhook(req: { headers: Headers; rawBody: string }): Promise<VerifiedEvent | null>;
  /** For reconciliation of orders whose webhook never came. */
  fetchStatus(providerPaymentId: string): Promise<{ status: ProviderStatus; amountKzt: number }>;
}
