export interface DatedItem {
  time: string;
}

export interface DayGroup<T> {
  /** Khóa `YYYY-MM-DD` (UTC) để React key. */
  key: string;
  /** Tiêu đề hiển thị tiếng Việt. */
  label: string;
  commits: T[];
}

const dayFormat = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Gom commit theo ngày (giữ đúng thứ tự server đưa vào). */
export function groupByDay<T extends DatedItem>(items: T[]): Array<DayGroup<T>> {
  const groups: Array<DayGroup<T>> = [];
  for (const item of items) {
    const key = item.time.slice(0, 10);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.key === key) {
      last.commits.push(item);
    } else {
      groups.push({key, label: dayFormat.format(new Date(`${key}T00:00:00Z`)), commits: [item]});
    }
  }
  return groups;
}
