/** 聊天气泡和附件 id。 */
export function chatUid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 待办项 id。 */
export function todoUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
