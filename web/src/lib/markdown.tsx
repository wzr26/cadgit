import type {ReactNode} from 'react';
import {Box} from '@primer/react';

/**
 * Render Markdown tối thiểu và AN TOÀN cho văn bản pháp lý (`legal/*.md`).
 *
 * KHÔNG dùng `dangerouslySetInnerHTML` với bất kỳ nội dung nào: mọi nút
 * văn bản đi qua React (tự thoát HTML). Chỉ hỗ trợ đúng tập cú pháp mà
 * file legal dùng: tiêu đề `#`–`###`, đoạn, danh sách `-`, bảng `|`,
 * **đậm**, liên kết `[chữ](đích)` (chỉ nhận `#…`, `/…` nội bộ và
 * `https://`; còn lại hiện chữ thuần). Mọi thứ khác hiện nguyên văn.
 */

interface InlinePart {
  key: number;
  node: ReactNode;
}

function renderInline(text: string): ReactNode[] {
  const parts: InlinePart[] = [];
  let key = 0;
  // Liên kết trước, rồi đậm; phần còn lại là chữ thuần (React tự thoát).
  const linkPattern = /\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  const pushBold = (segment: string) => {
    // `code` trước, rồi **đậm**; phần còn lại là chữ thuần.
    const codePattern = /`([^`]+)`/g;
    let cLast = 0;
    let cMatch: RegExpExecArray | null;
    const pushBoldInner = (inner: string) => {
      const boldPattern = /\*\*([^*]+)\*\*/g;
      let bLast = 0;
      let bMatch: RegExpExecArray | null;
      while ((bMatch = boldPattern.exec(inner)) !== null) {
        if (bMatch.index > bLast) {
          parts.push({key: key++, node: inner.slice(bLast, bMatch.index)});
        }
        parts.push({
          key: key++,
          node: <Box as="strong" key={`b${key}`}>{bMatch[1]}</Box>,
        });
        bLast = bMatch.index + bMatch[0].length;
      }
      if (bLast < inner.length) {
        parts.push({key: key++, node: inner.slice(bLast)});
      }
    };
    while ((cMatch = codePattern.exec(segment)) !== null) {
      if (cMatch.index > cLast) pushBoldInner(segment.slice(cLast, cMatch.index));
      parts.push({
        key: key++,
        node: (
          <Box
            as="code"
            key={`c${key}`}
            sx={{fontFamily: 'mono', fontSize: 1, bg: 'canvas.subtle', px: 1, borderRadius: 2}}
          >
            {cMatch[1]}
          </Box>
        ),
      });
      cLast = cMatch.index + cMatch[0].length;
    }
    if (cLast < segment.length) pushBoldInner(segment.slice(cLast));
  };
  while ((match = linkPattern.exec(text)) !== null) {
    if (match.index > last) pushBold(text.slice(last, match.index));
    const label = match[1] ?? '';
    const href = match[2] ?? '';
    if (/^(#|\/|https:\/\/)/.test(href)) {
      parts.push({
        key: key++,
        node: (
          <Box as="a" key={`a${key}`} href={href} sx={{color: 'accent.fg'}}>
            {label}
          </Box>
        ),
      });
    } else {
      parts.push({key: key++, node: `${label} (${href})`});
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) pushBold(text.slice(last));
  return parts.map(p => <span key={p.key}>{p.node}</span>);
}

function splitRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map(cell => cell.trim());
}

function isSeparator(line: string): boolean {
  const cells = splitRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell));
}

export function renderMarkdown(source: string, keyPrefix: string): ReactNode[] {
  const lines = source.split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  let listItems: string[] = [];
  const flushList = () => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    out.push(
      <Box as="ul" key={`${keyPrefix}-ul${key++}`} sx={{pl: 3, mb: 2}}>
        {items.map((item, index) => (
          <Box as="li" key={index} sx={{mb: 1}}>
            {renderInline(item)}
          </Box>
        ))}
      </Box>,
    );
  };
  while (i < lines.length) {
    const line = (lines[i] ?? '').trimEnd();
    const trimmed = line.trim();
    if (trimmed === '' || trimmed === '---') {
      flushList();
      i++;
      continue;
    }
    if (trimmed.startsWith('|') && i + 1 < lines.length && isSeparator(lines[i + 1] ?? '')) {
      flushList();
      const header = splitRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(splitRow((lines[i] ?? '').trim()));
        i++;
      }
      out.push(
        <Box key={`${keyPrefix}-table${key++}`} sx={{overflowX: 'auto', mb: 2}}>
          <Box
            as="table"
            sx={{borderCollapse: 'collapse', width: '100%', fontSize: 1}}
          >
            <Box as="thead">
              <Box as="tr">
                {header.map((cell, index) => (
                  <Box
                    as="th"
                    key={index}
                    sx={{border: 1, borderColor: 'border.default', p: 2, textAlign: 'left', bg: 'canvas.subtle'}}
                  >
                    {renderInline(cell)}
                  </Box>
                ))}
              </Box>
            </Box>
            <Box as="tbody">
              {rows.map((row, rowIndex) => (
                <Box as="tr" key={rowIndex}>
                  {header.map((_, cellIndex) => (
                    <Box
                      as="td"
                      key={cellIndex}
                      sx={{border: 1, borderColor: 'border.default', p: 2, verticalAlign: 'top'}}
                    >
                      {renderInline(row[cellIndex] ?? '')}
                    </Box>
                  ))}
                </Box>
              ))}
            </Box>
          </Box>
        </Box>,
      );
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushList();
      out.push(
        <Box as="h3" key={`${keyPrefix}-h${key++}`} sx={{fontSize: 2, fontWeight: '600', mt: 3, mb: 1}}>
          {renderInline(trimmed.slice(4))}
        </Box>,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushList();
      out.push(
        <Box as="h2" key={`${keyPrefix}-h${key++}`} sx={{fontSize: 3, fontWeight: '600', mt: 3, mb: 1}}>
          {renderInline(trimmed.slice(3))}
        </Box>,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      flushList();
      out.push(
        <Box as="h1" key={`${keyPrefix}-h${key++}`} sx={{fontSize: 4, fontWeight: '600', mb: 2}}>
          {renderInline(trimmed.slice(2))}
        </Box>,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('- ')) {
      listItems.push(trimmed.slice(2));
      i++;
      continue;
    }
    if (/^\d+\.\s/.test(trimmed)) {
      listItems.push(trimmed.replace(/^\d+\.\s/, ''));
      i++;
      continue;
    }
    if (trimmed.startsWith('> ')) {
      flushList();
      // Gộp các dòng quote liên tiếp thành một khối (đậm/code xuyên dòng).
      const quoteLines = [trimmed.slice(2)];
      i++;
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('> ')) {
        quoteLines.push((lines[i] ?? '').trim().slice(2));
        i++;
      }
      out.push(
        <Box
          as="blockquote"
          key={`${keyPrefix}-q${key++}`}
          sx={{borderLeft: '3px solid var(--borderColor-attention-emphasis)', pl: 2, ml: 0, mb: 2, color: 'fg.muted'}}
        >
          {renderInline(quoteLines.join(' '))}
        </Box>,
      );
      continue;
    }
    flushList();
    out.push(
      <Box as="p" key={`${keyPrefix}-p${key++}`} sx={{mb: 2}}>
        {renderInline(trimmed)}
      </Box>,
    );
    i++;
  }
  flushList();
  return out;
}
