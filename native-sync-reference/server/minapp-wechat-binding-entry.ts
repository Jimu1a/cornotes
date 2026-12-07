import { minappWechatBinding, minappWechatBindingStatus } from './minapp-wechat-binding';
import { minappBindingStore, type BindingCloudSdk } from './minapp-wechat-binding-store';

declare const BaaS: BindingCloudSdk;

type BindingEvent = { eventType?: string; data?: { action?: string } };
type BindingConfig = { appId: string; identityPepper: string; writable: boolean };

export function createBindingEntry(config: BindingConfig) {
  return async (event: BindingEvent) => {
    if (event?.eventType !== 'sdk' && event?.eventType !== 'wechat_message') {
      throw new Error('Unsupported binding invocation');
    }
    const store = minappBindingStore(BaaS, 'cornotes_wechat_bindings');
    if (event.eventType === 'sdk' && event.data?.action === 'status') {
      return minappWechatBindingStatus(event, store);
    }
    if (!config.writable) throw new Error('Binding writes are disabled');
    const binding = minappWechatBinding({
      appId: config.appId,
      triggerEventType: 'wechat_message',
      identityPepper: config.identityPepper,
      store,
    });
    if (event.eventType === 'sdk') return binding.handleSdk(event);
    return { status: await binding.claimFromWechat(event) };
  };
}

export async function main(event: BindingEvent) {
  return createBindingEntry({
    appId: process.env.CORNOTES_OFFICIAL_APP_ID ?? '',
    identityPepper: process.env.CORNOTES_BINDING_IDENTITY_PEPPER ?? '',
    writable: process.env.CORNOTES_BINDINGS_WRITE_ENABLED === 'true',
  })(event);
}
