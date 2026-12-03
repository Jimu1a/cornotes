type ObjectRecord = Record<string, unknown>;

function record(value: unknown): ObjectRecord | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as ObjectRecord;
  }
}

/**
 * The caller must configure the eventType observed on a genuine trigger job.
 * Only the platform's outer envelope may authenticate the invocation.
 */
export function minappWechatMessage(event: unknown, triggerEventType: string, appId: string): ObjectRecord {
  const invocation = record(event);
  const disallowed = ['sdk', 'open_api', 'api_gateway', 'user_dash', 'cloud_function'];
  if (!triggerEventType || disallowed.includes(triggerEventType) || invocation?.eventType !== triggerEventType) {
    throw new Error('Untrusted WeChat trigger invocation');
  }

  const data = record(invocation.data);
  const message = data?.subject === 'WeChatMessage' ? record(data.payload) : data;
  if (!appId || !message || message._AppId !== appId || typeof message.MsgType !== 'string' || !message.MsgType) {
    throw new Error('Invalid WeChat trigger payload');
  }

  return message;
}

/** Recognize control-shaped text even when the exact binding parser rejects it. */
export function isBindingControlText(content: unknown): content is string {
  return typeof content === 'string' &&
    /^\s*绑定(?:[\s:：]|$|[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-]))/u.test(content);
}
