import {useState} from 'react';
import {CheckCircleIcon, GitMergeIcon, XCircleIcon, QuestionIcon} from '@primer/octicons-react';
import {Box, Button, Dialog, Flash, Heading, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {ApiError, type Pull} from '../api/client';
import {useMergePull, usePatchPull} from '../api/pullQueries';
import {useBranchProtections} from '../api/protectionQueries';
import {ruleFor} from '../lib/branchProtection';

export interface ConflictItem {
  oid: string | null;
  layer?: string | null;
  kind?: string;
}

/** Đọc `details.conflicts` của lỗi 409 merge_conflict; trả null nếu lỗi không phải loại đó. */
export function conflictsOf(error: unknown): {items: ConflictItem[]; count: number} | null {
  if (!(error instanceof ApiError) || error.code !== 'merge_conflict') return null;
  const details = error.details as {conflicts?: unknown; count?: unknown} | undefined;
  const items = Array.isArray(details?.conflicts)
    ? (details.conflicts as ConflictItem[]).filter(item => typeof item?.oid === 'string')
    : [];
  const count = typeof details?.count === 'number' ? details.count : items.length;
  return {items, count};
}

/**
 * Danh sách xung đột hiện trên trang: có ngay khi mở PR (`pull.conflicts`, khi
 * `mergeable = false`); nếu lần merge vừa bị 409 thì lấy danh sách của lỗi đó.
 */
export function conflictListOf(
  pull: {mergeable?: boolean | null; conflicts?: ConflictItem[]},
  error: unknown,
): {items: ConflictItem[]; count: number} {
  const fromError = conflictsOf(error);
  if (fromError !== null && fromError.items.length > 0) return fromError;
  const items = pull.mergeable === false && pull.conflicts !== undefined ? pull.conflicts : [];
  return {items, count: items.length};
}

/**
 * Khối trạng thái merge của PR (DESIGN_SYSTEM §7.2, §7.4). Nút Merge chỉ bật khi
 * server báo `mergeable = true` và người dùng có quyền Write; có hộp xác nhận,
 * chống bấm đúp, và chỉ báo thành công khi server trả 200.
 */
export function MergeBox({
  owner,
  repo,
  pull,
  canWrite,
  canClose,
}: {
  owner: string;
  repo: string;
  pull: Pull;
  canWrite: boolean;
  canClose: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const merge = useMergePull(owner, repo, pull.number);
  const patch = usePatchPull(owner, repo, pull.number);
  const mergeConflict = conflictsOf(merge.error);
  const conflicts = conflictListOf(pull, merge.error);
  const pending = merge.isPending || patch.isPending;
  // Nhánh đích yêu cầu lượt duyệt: tính năng duyệt chưa có, nên không merge được (P7-03).
  const rulesQuery = useBranchProtections(owner, repo);
  const approvalsNeeded = ruleFor(rulesQuery.data ?? [], pull.base)?.requiredApprovals ?? 0;

  if (pull.state === 'merged') {
    return (
      <Box sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1, display: 'flex', gap: 2, alignItems: 'center'}}>
          <GitMergeIcon aria-hidden="true" /> Pull request đã merge
        </Heading>
        <Text as="p" sx={{m: 0, fontSize: 1}}>
          Đã merge vào <span className="mono">{pull.base}</span>
          {pull.mergeCommit ? (
            <>
              {' '}tại commit{' '}
              <RouterLink to={`/${owner}/${repo}/commit/${pull.mergeCommit}`} className="mono">
                {pull.mergeCommit.slice(0, 8)}
              </RouterLink>
            </>
          ) : null}
          .
        </Text>
      </Box>
    );
  }

  if (pull.state === 'closed') {
    return (
      <Box sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1, display: 'flex', gap: 2, alignItems: 'center'}}>
          <XCircleIcon aria-hidden="true" /> Pull request đã đóng
        </Heading>
        <Text as="p" sx={{m: 0, fontSize: 1, color: 'fg.muted'}}>
          Không merge được pull request đã đóng. Mở lại để tiếp tục.
        </Text>
        {canClose ? (
          <Box sx={{mt: 3}}>
            <Button
              disabled={pending}
              loading={patch.isPending}
              onClick={() => {
                patch.mutate({state: 'open'});
              }}
            >
              Mở lại pull request
            </Button>
          </Box>
        ) : null}
        {patch.isError ? <ErrorFlash error={patch.error} /> : null}
      </Box>
    );
  }

  // Đang mở: mergeable quyết định nội dung; `null` nghĩa là chưa biết, không được khẳng định.
  const mergeable = pull.mergeable;
  const canMerge = canWrite && mergeable === true && approvalsNeeded === 0 && !pending && !merge.isSuccess;

  return (
    <Box sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
      {mergeable === true ? (
        <Heading as="h3" sx={{fontSize: 1, mb: 1, display: 'flex', gap: 2, alignItems: 'center'}}>
          <CheckCircleIcon aria-hidden="true" /> Có thể merge
        </Heading>
      ) : mergeable === false ? (
        <Heading as="h3" sx={{fontSize: 1, mb: 1, display: 'flex', gap: 2, alignItems: 'center'}}>
          <XCircleIcon aria-hidden="true" /> Có xung đột
        </Heading>
      ) : (
        <Heading as="h3" sx={{fontSize: 1, mb: 1, display: 'flex', gap: 2, alignItems: 'center'}}>
          <QuestionIcon aria-hidden="true" /> Chưa xác định có merge được không
        </Heading>
      )}

      <Text as="p" sx={{m: 0, fontSize: 1, color: 'fg.muted'}}>
        {mergeable === true
          ? `Nhánh ${pull.head} có thể merge vào ${pull.base} mà không xung đột.`
          : mergeable === false
            ? 'Có xung đột — hãy pull về và giải bằng lệnh CG_PULL trong AutoCAD. Web chưa giải xung đột.'
            : 'Không đọc được trạng thái merge của nhánh (có thể nhánh đã bị xóa). Không merge được cho đến khi xác định được.'}
      </Text>

      {conflicts.items.length > 0 ? (
        <Box as="ul" sx={{mt: 2, mb: 0, pl: 3, fontSize: 1}} aria-label="Object xung đột">
          {conflicts.items.slice(0, 50).map((item, index) => (
            <Box as="li" key={`${item.oid ?? 'layer'}-${index}`}>
              {item.oid !== null ? (
                <RouterLink to={`/${owner}/${repo}/object/${item.oid}`} className="mono">
                  {item.oid}
                </RouterLink>
              ) : (
                <span>Xung đột thuộc tính layer</span>
              )}
              {item.layer ? ` · layer ${item.layer}` : ''}
            </Box>
          ))}
          {conflicts.count > 50 ? <li>và {conflicts.count - 50} object khác</li> : null}
        </Box>
      ) : null}

      {approvalsNeeded > 0 ? (
        <Text as="p" sx={{mt: 2, mb: 0, fontSize: 1, color: 'fg.muted'}}>
          Nhánh {pull.base} cần {approvalsNeeded} lượt duyệt trước khi merge. Tính năng duyệt pull request chưa có, nên chưa merge được.
        </Text>
      ) : null}

      {!canWrite ? (
        <Text as="p" sx={{mt: 2, mb: 0, fontSize: 1, color: 'fg.muted'}}>
          Cần quyền Write để merge pull request này.
        </Text>
      ) : null}

      {merge.isError && mergeConflict === null ? <ErrorFlash error={merge.error} /> : null}
      {merge.isError && mergeConflict !== null ? (
        <Flash variant="danger" sx={{mt: 3}} role="alert">
          Merge thất bại vì có xung đột. Không có thay đổi nào được ghi.
        </Flash>
      ) : null}
      {merge.isSuccess ? (
        <Flash variant="success" sx={{mt: 3}} role="status">
          Đã merge pull request.
        </Flash>
      ) : null}
      {patch.isError ? <ErrorFlash error={patch.error} /> : null}

      <Box sx={{mt: 3, display: 'flex', gap: 2, flexWrap: 'wrap'}}>
        <Button
          variant="primary"
          leadingVisual={GitMergeIcon}
          disabled={!canMerge}
          loading={merge.isPending}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Merge pull request
        </Button>
        {canClose ? (
          <Button
            disabled={pending}
            loading={patch.isPending}
            onClick={() => {
              patch.mutate({state: 'closed'});
            }}
          >
            Đóng pull request
          </Button>
        ) : null}
      </Box>

      {confirming ? (
        <Dialog
          title={`Merge pull request #${pull.number}?`}
          onClose={() => {
            setConfirming(false);
          }}
          footerButtons={[
            {content: 'Hủy', onClick: () => setConfirming(false)},
            {
              content: 'Merge pull request',
              buttonType: 'primary',
              onClick: () => {
                setConfirming(false);
                merge.mutate();
              },
            },
          ]}
        >
          <Text as="p" sx={{mt: 0}}>
            Nhánh <span className="mono">{pull.base}</span> sẽ nhận các commit của{' '}
            <span className="mono">{pull.head}</span>. Thao tác này ghi vào nhánh đích và không hoàn tác bằng nút trên web.
          </Text>
        </Dialog>
      ) : null}
    </Box>
  );
}

function ErrorFlash({error}: {error: unknown}) {
  const message = error instanceof ApiError ? error.message : 'Có lỗi không xác định. Hãy thử lại.';
  return (
    <Flash variant="danger" sx={{mt: 3}} role="alert">
      {message}
    </Flash>
  );
}
