import { describe, expect, it } from 'vitest';
import type { ProjectData } from '@shared/types';
import { ev } from '../services/test-helpers';
import { fillOmittedAttachments } from './versionHistory';

const data = (events: ProjectData['events']): ProjectData => ({ venues: [], dates: [], events });

describe('fillOmittedAttachments', () => {
  it('用目前資料裡同賽程、同檔名的附件補回內容；找不到的不還原', () => {
    const snapshot = data([
      ev('a', { attachments: [{ name: '道次表.png', type: 'image' }, { name: '已刪除.pdf', type: 'pdf' }] }),
      ev('b', { attachments: [{ name: 'x.png', type: 'image', dataUrl: 'data:keep' }] }),
    ]);
    const current = data([ev('a', { attachments: [{ name: '道次表.png', type: 'image', dataUrl: 'data:png' }] })]);
    const { data: out, missing } = fillOmittedAttachments(snapshot, current);
    expect(out.events[0].attachments).toEqual([{ name: '道次表.png', type: 'image', dataUrl: 'data:png' }]);
    expect(out.events[1].attachments[0].dataUrl).toBe('data:keep');
    expect(missing).toBe(1);
  });

  it('存在 R2 的附件（有 key）不算找不到；補回時也可以用目前資料的 key', () => {
    const snapshot = data([
      ev('a', { attachments: [{ name: 'r2.png', type: 'image', key: 'p/aaaaaaaa' }, { name: '舊.png', type: 'image' }] }),
    ]);
    const current = data([ev('a', { attachments: [{ name: '舊.png', type: 'image', key: 'p/bbbbbbbb' }] })]);
    const { data: out, missing } = fillOmittedAttachments(snapshot, current);
    expect(out.events[0].attachments).toEqual([
      { name: 'r2.png', type: 'image', key: 'p/aaaaaaaa' },
      { name: '舊.png', type: 'image', key: 'p/bbbbbbbb' },
    ]);
    expect(missing).toBe(0);
  });
});
