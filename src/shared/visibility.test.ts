import { describe, expect, it } from 'vitest';
import type { ProjectSettings } from './types';
import { DEFAULT_VISIBILITY, VISIBILITY_FIELDS, visibilityOf, withVisibility } from './visibility';

describe('visibilityOf', () => {
  it('沒有設定時用預設值：導師看不到器材、志工與公差、細流表，工作人員全部看得到', () => {
    const teacher = visibilityOf(undefined, 'teacher');
    expect(teacher).toEqual(DEFAULT_VISIBILITY.teacher);
    expect(teacher.equipment).toBe(false);
    expect(teacher.crew).toBe(false);
    expect(teacher.rundown).toBe(false);
    expect(teacher.referees).toBe(true);
    expect(Object.values(visibilityOf({}, 'staff')).every(Boolean)).toBe(true);
  });

  it('管理者一律看得到全部（不管設定）', () => {
    const settings: ProjectSettings = {
      visibility: { teacher: { referees: false }, staff: { referees: false }, admin: { referees: false } },
    };
    const admin = visibilityOf(settings, 'admin');
    for (const f of VISIBILITY_FIELDS) expect(admin[f.id]).toBe(true);
  });

  it('存過的設定覆蓋預設值，沒存的欄位用預設值，不合法的值略過', () => {
    const settings = {
      visibility: { teacher: { referees: false, equipment: true, venues: 'no', unknown: false } },
    } as unknown as ProjectSettings;
    const teacher = visibilityOf(settings, 'teacher');
    expect(teacher.referees).toBe(false);
    expect(teacher.equipment).toBe(true);
    expect(teacher.venues).toBe(true);
    expect(teacher.crew).toBe(false);
    expect(Object.keys(teacher).sort()).toEqual(VISIBILITY_FIELDS.map((f) => f.id).sort());
    expect(visibilityOf(settings, 'staff')).toEqual(DEFAULT_VISIBILITY.staff);
  });

  it('回傳的是副本，修改不會影響預設值', () => {
    const teacher = visibilityOf(undefined, 'teacher');
    teacher.referees = false;
    expect(DEFAULT_VISIBILITY.teacher.referees).toBe(true);
  });
});

describe('withVisibility', () => {
  it('只改指定身分的一個欄位，其他欄位與另一個身分保持不變', () => {
    const settings: ProjectSettings = { visibility: { staff: { crew: false } } };
    const next = withVisibility(settings, 'teacher', 'referees', false);
    expect(next.teacher).toEqual({ ...DEFAULT_VISIBILITY.teacher, referees: false });
    expect(next.staff).toEqual({ ...DEFAULT_VISIBILITY.staff, crew: false });
  });

  it('可以讓導師看到預設隱藏的欄位，並保留之前的修改', () => {
    const first = withVisibility(undefined, 'teacher', 'referees', false);
    const second = withVisibility({ visibility: first }, 'teacher', 'equipment', true);
    expect(second.teacher.referees).toBe(false);
    expect(second.teacher.equipment).toBe(true);
    expect(second.staff).toEqual(DEFAULT_VISIBILITY.staff);
  });

  it('不會修改傳入的設定', () => {
    const settings: ProjectSettings = { visibility: { teacher: { referees: true } } };
    withVisibility(settings, 'teacher', 'referees', false);
    expect(settings.visibility).toEqual({ teacher: { referees: true } });
  });
});
