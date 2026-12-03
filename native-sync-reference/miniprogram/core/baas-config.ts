import type { BaasSdk, BaasTestConfig } from './baas-session';
import type { BaasTables } from './baas-table';

export type BaasBinding = { sdk: BaasSdk & BaasTables; config: BaasTestConfig };
// Replaced only by the opt-in test build. Normal builds never load the SDK.
export function testBaasBinding(): BaasBinding | null { return null; }
