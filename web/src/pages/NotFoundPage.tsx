import {NoAccessState} from '../components/states';

/** Route không tồn tại. */
export function NotFoundPage() {
  return <NoAccessState title="Không tìm thấy trang" hint={<>Đường dẫn này không tồn tại trên cadgit.</>} />;
}
