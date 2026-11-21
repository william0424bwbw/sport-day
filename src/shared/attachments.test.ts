import { describe, expect, it } from 'vitest';
import {
  attachmentKey,
  attachmentUrl,
  decodeDataUrl,
  newAttachmentId,
  ATTACHMENT_ID_RE,
  parseAttachmentKey,
  referencedKeys,
  sniffAttachmentType,
} from './attachments';
import { projectDataSchema } from './schema';

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);

describe('附件 key 與網址', () => {
  it('key = <專案>/<附件 id>；網址用 key 裡的專案（練習場也指回原本的檔案）', () => {
    expect(attachmentKey('school-115', 'abcdefgh')).toBe('school-115/abcdefgh');
    expect(parseAttachmentKey('school-115/abcdefgh')).toEqual({ projectId: 'school-115', attId: 'abcdefgh' });
    expect(attachmentUrl('school-115/abcdefgh')).toBe('/api/projects/school-115/attachments/abcdefgh');
    for (const bad of ['', 'abc', 'p/short', 'p/abc defgh', '../x/abcdefgh', 'p/abcdefgh/x', 3]) {
      expect(parseAttachmentKey(bad)).toBeNull();
    }
    expect(attachmentUrl('nope')).toBeNull();
  });

  it('新的附件 id 符合格式、不重複', () => {
    const ids = new Set(Array.from({ length: 50 }, newAttachmentId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(ATTACHMENT_ID_RE.test(id)).toBe(true);
  });
});

describe('依內容判斷類型', () => {
  it('JPEG、PNG、WebP、PDF', () => {
    expect(sniffAttachmentType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffAttachmentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffAttachmentType(text('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffAttachmentType(text('%PDF-1.7\n'))).toBe('application/pdf');
    // PDF 前面有少量其他位元組也可以
    expect(sniffAttachmentType(text('\n\n%PDF-1.4'))).toBe('application/pdf');
  });
  it('其他類型（HTML、SVG、GIF、空的）都不接受', () => {
    expect(sniffAttachmentType(text('<html></html>'))).toBeNull();
    expect(sniffAttachmentType(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffAttachmentType(text('GIF89a'))).toBeNull();
    expect(sniffAttachmentType(new Uint8Array())).toBeNull();
    expect(sniffAttachmentType(text('RIFF\0\0\0\0WAVE'))).toBeNull();
  });
});

describe('data URL（搬移舊附件用）', () => {
  it('base64 與一般文字', () => {
    expect(decodeDataUrl('data:image/png;base64,iVBORw0KGgo=')).toEqual({ mime: 'image/png', bytes: bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) });
    expect(decodeDataUrl('data:text/plain,%25PDF')?.bytes).toEqual(text('%PDF'));
    expect(decodeDataUrl('https://x')).toBeNull();
    expect(decodeDataUrl('data:image/png;base64,***')).toBeNull();
  });
});

describe('賽程用到哪些 key', () => {
  it('只算格式正確的 key，重複的只算一次', () => {
    const project = {
      events: [
        { attachments: [{ key: 'p/aaaaaaaa' }, { dataUrl: 'data:,x' }, { key: 'bad' }] },
        { attachments: [{ key: 'p/aaaaaaaa' }, { key: 'p/bbbbbbbb' }] },
        { attachments: 'x' },
        null,
      ],
    };
    expect(referencedKeys(project).sort()).toEqual(['p/aaaaaaaa', 'p/bbbbbbbb']);
    expect(referencedKeys(null)).toEqual([]);
  });
});

describe('寫入規則', () => {
  const withAtt = (a: unknown) => ({ venues: [], dates: [], events: [{ id: 'e1', attachments: [a] }] });
  it('新格式 { name, type, key } 可以；舊格式 dataUrl 照常可以；key 格式不對 → 擋下', () => {
    expect(projectDataSchema.safeParse(withAtt({ name: 'a.png', type: 'image', key: 'p1/abcdefgh' })).success).toBe(true);
    expect(projectDataSchema.safeParse(withAtt({ name: 'a.png', type: 'image', dataUrl: 'data:image/png;base64,AA==' })).success).toBe(true);
    const bad = projectDataSchema.safeParse(withAtt({ name: 'a.png', type: 'image', key: '../etc/passwd' }));
    expect(bad.success).toBe(false);
  });
});
