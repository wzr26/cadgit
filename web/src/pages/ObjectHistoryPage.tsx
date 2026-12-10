import {useMemo, useState} from 'react';
import {Box, Button, Heading, Label, Link, Text} from '@primer/react';
import {Link as RouterLink, useParams} from 'react-router-dom';

import {ApiError, type DisplayFeature, type ObjectHistoryEntry} from '../api/client';
import {useCommitDiff, useObjectHistory, useRepo} from '../api/queries';
import {HistoryTable} from '../components/HistoryTable';
import {ObjectComments} from '../components/ObjectComments';
import {ObjectMiniMap} from '../components/ObjectMiniMap';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../components/states';
import {DIFF_STYLE} from '../lib/diffStyle';

/** Tách diff của commit thành bản cũ / bản này của một oid. */
export function splitOidVersions(
  diff:
    | {
        added?: {features?: DisplayFeature[]};
        removed?: {features?: DisplayFeature[]};
        modifiedOld?: {features?: DisplayFeature[]};
        modifiedNew?: {features?: DisplayFeature[]};
        moved?: {features?: DisplayFeature[]};
      }
    | undefined,
  oid: string,
  change: string,
): {oldFeatures: DisplayFeature[]; newFeatures: DisplayFeature[]} {
  const pick = (set: {features?: DisplayFeature[]} | undefined): DisplayFeature[] =>
    (set?.features ?? []).filter(
      feature => (feature as DisplayFeature).properties?.oid === oid,
    ) as DisplayFeature[];
  if (diff === undefined) return {oldFeatures: [], newFeatures: []};
  switch (change) {
    case 'add':
      return {oldFeatures: [], newFeatures: pick(diff.added)};
    case 'delete':
      return {oldFeatures: pick(diff.removed), newFeatures: []};
    case 'modify':
      return {oldFeatures: pick(diff.modifiedOld), newFeatures: pick(diff.modifiedNew)};
    case 'move':
      return {oldFeatures: [], newFeatures: pick(diff.moved)};
    default:
      return {oldFeatures: [], newFeatures: []};
  }
}

/** Đếm số đỉnh của một geometry GeoJSON. */
export function countVertices(geometry: unknown): number {
  if (!Array.isArray(geometry)) return 0;
  if (geometry.length === 0) return 0;
  if (typeof geometry[0] === 'number') return 1;
  return (geometry as unknown[]).reduce<number>(
    (sum, part) => sum + countVertices(part),
    0,
  );
}

function featureSummary(feature: DisplayFeature | undefined): {
  type: string | null;
  layer: string | null;
  vertices: number | null;
} {
  if (feature === undefined) return {type: null, layer: null, vertices: null};
  const props = (feature.properties ?? {}) as Record<string, unknown>;
  return {
    type: typeof props.type === 'string' ? props.type : null,
    layer: typeof props.layer === 'string' ? props.layer : null,
    vertices: feature.geometry !== undefined ? countVertices((feature.geometry as {coordinates?: unknown}).coordinates) : null,
  };
}

/** Một dòng bảng thuộc tính: giá trị cũ → mới, đánh dấu khi khác nhau. */
function AttributeRow({
  label,
  oldValue,
  newValue,
}: {
  label: string;
  oldValue: string | null;
  newValue: string | null;
}) {
  const changed = oldValue !== newValue;
  return (
    <Box
      as="tr"
      sx={changed ? {bg: 'attention.subtle'} : undefined}
    >
      <Box as="td" sx={{p: 1, fontSize: 1, fontWeight: changed ? '600' : '400'}}>
        {label}
      </Box>
      <Box as="td" sx={{p: 1, fontSize: 1, color: 'fg.muted'}}>
        {oldValue ?? '—'}
      </Box>
      <Box as="td" sx={{p: 1, fontSize: 1}}>
        {newValue ?? '—'}
        {changed ? (
          <Label variant="attention" size="small" sx={{ml: 1}}>
            đổi
          </Label>
        ) : null}
      </Box>
    </Box>
  );
}

/**
 * Lịch sử một object kiểu GitHub (P6-12, tương đương blame/file history):
 * mở trang thì tự chọn phiên bản mới nhất và hiện hình ngay; chọn một phiên
 * bản thì bản đồ chồng bản trước (nét đứt, "bản cũ") và bản này (nét liền),
 * kèm chú giải; dưới là bảng thuộc tính (đánh dấu trường đổi so với bản
 * trước); phiên bản xóa hiện bản cuối trước khi xóa và ghi rõ đã xóa ở đâu.
 */
export function ObjectHistoryPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const oid = params.oid !== undefined ? decodeURIComponent(params.oid) : '';

  const repoQuery = useRepo(owner, repo);
  const historyQuery = useObjectHistory(owner, repo, oid, repoQuery.isSuccess);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);

  const entries = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);
  // Tự chọn phiên bản mới nhất khi mở trang (người xem vẫn đổi được).
  const effectiveHash = selectedHash ?? entries[0]?.commit.hash ?? null;
  const selectedEntry: ObjectHistoryEntry | null =
    entries.find(entry => entry.commit.hash === effectiveHash) ?? null;
  const versionQuery = useCommitDiff(owner, repo, selectedEntry?.commit.hash ?? '', selectedEntry !== null);

  if (repoQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NoAccessState title="Không tìm thấy kho bản vẽ" />;
    }
    return (
      <ErrorState
        message="Không tải được kho bản vẽ."
        onRetry={() => {
          void repoQuery.refetch();
        }}
      />
    );
  }
  const data = repoQuery.data;
  if (data === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;
  const base = `/${data.owner.login}/${data.name}`;

  if (historyQuery.isLoading) {
    return (
      <RepoShell base={base} repoData={data} oid={oid}>
        <LoadingState label="Đang tải lịch sử object…" />
      </RepoShell>
    );
  }
  if (historyQuery.isError) {
    return (
      <RepoShell base={base} repoData={data} oid={oid}>
        <ErrorState
          message="Không tải được lịch sử object."
          onRetry={() => {
            void historyQuery.refetch();
          }}
        />
      </RepoShell>
    );
  }
  if (entries.length === 0) {
    return (
      <RepoShell base={base} repoData={data} oid={oid}>
        <NoAccessState
          title="Object chưa từng tồn tại"
          hint={
            <>
              Không có phiên bản nào của <span className="mono">{oid}</span> trong kho bản vẽ này.
            </>
          }
        />
        {/* Object mới chỉ có trên nhánh của pull request vẫn có thể đã được bình luận. */}
        <ObjectComments owner={data.owner.login} repo={data.name} oid={oid} />
      </RepoShell>
    );
  }

  const {oldFeatures, newFeatures} = splitOidVersions(
    versionQuery.data,
    oid,
    selectedEntry?.change ?? '',
  );
  const oldSummary = featureSummary(oldFeatures[0]);
  const newSummary = featureSummary(newFeatures[0]);
  const isDelete = selectedEntry?.change === 'delete';

  return (
    <RepoShell base={base} repoData={data} oid={oid}>
      <Box
        sx={{
          display: 'flex',
          flexDirection: ['column', 'column', 'row'],
          gap: 3,
          alignItems: 'flex-start',
        }}
      >
        <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
          <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
            Lịch sử ({entries.length} phiên bản)
          </Heading>
          <HistoryTable
            owner={data.owner.login}
            repo={data.name}
            entries={entries}
            selectedHash={effectiveHash}
            onSelect={setSelectedHash}
          />
        </Box>
        <Box sx={{width: ['100%', '100%', '360px'], flexShrink: 0}}>
          <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
            {selectedEntry === null
              ? 'Chọn một phiên bản để xem hình'
              : `Hình ở ${selectedEntry.commit.hash.slice(0, 8)}`}
          </Heading>
          {selectedEntry === null ? (
            <EmptyState title="Chưa chọn phiên bản nào" />
          ) : versionQuery.isLoading ? (
            <LoadingState label="Đang tải hình phiên bản…" />
          ) : versionQuery.isError ? (
            <ErrorState
              message="Không tải được hình."
              onRetry={() => {
                void versionQuery.refetch();
              }}
            />
          ) : (
            <Box>
              {isDelete ? (
                <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
                  Đã xóa ở commit{' '}
                  <Link as={RouterLink} to={`${base}/commit/${selectedEntry.commit.hash}`} className="mono">
                    {selectedEntry.commit.hash.slice(0, 8)}
                  </Link>
                  . Dưới đây là bản cuối trước khi xóa (nét đứt).
                </Text>
              ) : null}
              <ObjectMiniMap oldFeatures={oldFeatures} newFeatures={newFeatures} />
              <Box sx={{display: 'flex', gap: 3, mt: 2, mb: 2, flexWrap: 'wrap'}} aria-label="Chú giải bản cũ và bản này">
                <Box sx={{display: 'flex', alignItems: 'center', gap: 1}}>
                  <Box
                    aria-hidden="true"
                    sx={{width: 24, borderTop: `3px dashed ${DIFF_STYLE.modifiedOld.stroke}`, flexShrink: 0}}
                  />
                  <Text sx={{fontSize: 1}}>Bản cũ (nét đứt)</Text>
                </Box>
                <Box sx={{display: 'flex', alignItems: 'center', gap: 1}}>
                  <Box
                    aria-hidden="true"
                    sx={{width: 24, borderTop: `3px solid ${DIFF_STYLE.modifiedNew.stroke}`, flexShrink: 0}}
                  />
                  <Text sx={{fontSize: 1}}>Bản này (nét liền)</Text>
                </Box>
              </Box>
              <Box
                as="table"
                aria-label="Thuộc tính object"
                sx={{width: '100%', borderCollapse: 'collapse', border: 1, borderColor: 'border.default', borderRadius: 2, mb: 2}}
              >
                <Box as="tbody">
                  <AttributeRow label="Kiểu" oldValue={oldSummary.type} newValue={newSummary.type ?? selectedEntry.type ?? null} />
                  <AttributeRow label="Layer" oldValue={oldSummary.layer} newValue={newSummary.layer} />
                  <AttributeRow
                    label="Số đỉnh"
                    oldValue={oldSummary.vertices === null ? null : String(oldSummary.vertices)}
                    newValue={newSummary.vertices === null ? null : String(newSummary.vertices)}
                  />
                </Box>
              </Box>
              <Button as={RouterLink} to={`${base}/commit/${selectedEntry.commit.hash}`}>
                Xem commit
              </Button>
            </Box>
          )}
        </Box>
      </Box>
      <ObjectComments owner={data.owner.login} repo={data.name} oid={oid} />
    </RepoShell>
  );
}

function RepoShell({
  base,
  repoData,
  oid,
  children,
}: {
  base: string;
  repoData: Parameters<typeof RepoHeader>[0]['repo'];
  oid: string;
  children: React.ReactNode;
}) {
  return (
    <Box>
      <RepoHeader repo={repoData} />
      <RepoTabsBar repo={repoData} current="drawing" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
          Lịch sử object <span className="mono">{oid.slice(0, 8)}</span>
        </Heading>
        {children}
      </Box>
    </Box>
  );
}
