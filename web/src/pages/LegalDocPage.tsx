import {Box, Heading} from '@primer/react';

import {renderMarkdown} from '../lib/markdown';
import termsSource from 'legal-terms';
import privacySource from 'legal-privacy';

/**
 * Trang văn bản pháp lý (`/terms`, `/privacy`): hiển thị đúng nội dung
 * file `legal/*.md` qua render Markdown an toàn (không
 * `dangerouslySetInnerHTML` — xem `lib/markdown.tsx`).
 */
export function LegalDocPage({kind}: {kind: 'terms' | 'privacy'}) {
  // Bỏ tiêu đề `# …` đầu file: trang đã có tiêu đề riêng, tránh hiện hai lần.
  const source = (kind === 'terms' ? termsSource : privacySource).replace(/^#\s[^\n]*\n+/, '');
  const title = kind === 'terms' ? 'Điều khoản dịch vụ' : 'Chính sách quyền riêng tư';
  return (
    <Box sx={{maxWidth: '720px', mx: 'auto', mt: 4, mb: 6}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 3}}>
        {title}
      </Heading>
      <Box>{renderMarkdown(source, kind)}</Box>
    </Box>
  );
}
