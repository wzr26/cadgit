/**
 * Câu "đi trước / đi sau" của trang Compare, viết theo kiểu GitHub bằng
 * tiếng Việt: "`head` đi trước `base` N commit và đi sau M commit".
 */
export function aheadBehindText(head: string, base: string, ahead: number, behind: number): string {
  if (ahead > 0 && behind > 0) {
    return `${head} đi trước ${base} ${ahead} commit và đi sau ${behind} commit`;
  }
  if (ahead > 0) {
    return `${head} đi trước ${base} ${ahead} commit`;
  }
  if (behind > 0) {
    return `${head} đi sau ${base} ${behind} commit`;
  }
  return 'hai vế giống hệt nhau';
}
