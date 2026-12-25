/** 编辑器回写必须属于当前打开的页；换页后旧实例的 save 不能改新页标题 */
export function acceptsEditorChange(currentPageId: string | null | undefined, fromPageId?: string | null): boolean {
  if (!fromPageId) {
    return true;
  }
  return Boolean(currentPageId) && currentPageId === fromPageId;
}

export function isCurrentOpen(ticket: number, current: number): boolean {
  return ticket === current;
}
