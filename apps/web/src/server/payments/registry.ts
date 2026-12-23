import 'server-only';
import { env, type Env } from '@/lib/env';
import type { PaymentProvider } from './provider';

/**
 * Adapters by the value of PAYMENT_PROVIDER. Empty until the owner signs a contract and gets
 * sandbox keys: an adapter written without the provider's documentation would only look like one.
 * How to add one: docs/payments.md. Until then parents pay by transfer (method «manual»).
 */
const adapters: Record<string, (env: Env) => PaymentProvider> = {};

export function configuredProvider(): PaymentProvider | null {
  const code = env().PAYMENT_PROVIDER;
  if (!code) return null;
  const create = adapters[code];
  // A typo must not silently switch online payment off.
  if (!create) throw new Error(`PAYMENT_PROVIDER "${code}" has no adapter (docs/payments.md)`);
  return create(env());
}
