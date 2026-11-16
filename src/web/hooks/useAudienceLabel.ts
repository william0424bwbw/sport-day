// 賽程的受眾顯示文字（例如「三～六年級」）；沒有指定受眾時回傳空字串。
// 即使標題已經寫了同樣的文字也照樣顯示：受眾以勾選為準，一律明確列出。
import { audiencesOf, formatAudiences, hasAudience } from '@shared/blocks';
import type { ScheduleEvent } from '@shared/types';
import { useProject } from '../stores/project';

export function useAudienceLabel(ev: ScheduleEvent | null | undefined): string {
  const settings = useProject((s) => s.settings);
  if (!ev || !hasAudience(ev)) return '';
  return formatAudiences(ev.audienceIds, audiencesOf(settings));
}
