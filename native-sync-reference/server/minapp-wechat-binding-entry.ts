import { minappWechatBinding, minappWechatBindingStatus } from './minapp-wechat-binding';
import { minappBindingStore, type BindingCloudSdk } from './minapp-wechat-binding-store';

declare const BaaS: BindingCloudSdk;

export async function main(event: { eventType?: string; data?: { action?: string } }) {
  if (event?.eventType !== 'sdk' && event?.eventType !== 'wechat_message') throw new Error('Unsupported binding invocation');
  const appId = process.env.CORNOTES_OFFICIAL_APP_ID ?? '';
  const identityPepper = process.env.CORNOTES_BINDING_IDENTITY_PEPPER ?? '';
  const writable = process.env.CORNOTES_BINDINGS_WRITE_ENABLED === 'true';
  const store = minappBindingStore(BaaS, 'cornotes_wechat_bindings');
  if (event?.eventType === 'sdk' && event.data?.action === 'status') {
    return minappWechatBindingStatus(event, store);
  }
  if (!writable) throw new Error('Binding writes are disabled');
  const binding = minappWechatBinding({
    appId,
    triggerEventType: 'wechat_message',
    identityPepper,
    store,
  });

  if (event?.eventType === 'sdk') {
    return binding.handleSdk(event);
  }
  return { status: await binding.claimFromWechat(event) };
}
