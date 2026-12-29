/** A receipt parser may reject the entire delivery, including an accompanying success claim. */
export function privateReply<T extends object>(data: unknown, requestId: string,
  admitted: { instanceId: string; userLogId: string } | undefined, parse: (raw: unknown) => T | false | undefined) {
  if (!admitted || !data || typeof data !== 'object') return
  // Older servers returned the answer only to the live tab. Current Ask owns its history.
  const legacy = 'resource_private' in data && data.resource_private === true
  if ((!legacy && !('resource_outcome' in data)) ||
      ('replayed' in data && data.replayed !== false) || ('request_id' in data && data.request_id !== requestId) ||
      ('resource_outcome' in data && data.resource_outcome !== 'completed') ||
      !('instance_id' in data) || data.instance_id !== admitted.instanceId || !('user_log_id' in data) || data.user_log_id !== admitted.userLogId) return
  const text = 'assistant_response' in data && typeof data.assistant_response === 'string' ? data.assistant_response.slice(0, 32000) : ''
  const raw = 'resource_receipt' in data ? data.resource_receipt : undefined
  const receipt = parse(raw)
  if (receipt === false) return
  if (text || receipt) return { instanceId: admitted.instanceId, requestId, text, ...(!legacy && { persisted: true }),
    ...(receipt && { receipt, userLogId: admitted.userLogId }) }
}
