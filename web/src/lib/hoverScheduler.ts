/**
 * Gộp các lần gọi dồn dập vào một khung hình. Dùng cho `pointermove` trên
 * bản đồ: chỉ chạy `forEachFeatureAtPixel` tối đa một lần mỗi
 * `requestAnimationFrame`, không chạy theo từng pixel (bẫy P6-15).
 */
export function createRafThrottle<T>(callback: (value: T) => void): (value: T) => void {
  let scheduled = false;
  let pending: T | undefined;
  let hasPending = false;

  function run(): void {
    scheduled = false;
    if (!hasPending) return;
    hasPending = false;
    callback(pending as T);
  }

  return (value: T) => {
    pending = value;
    hasPending = true;
    if (scheduled) return;
    scheduled = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 16);
    }
  };
}
