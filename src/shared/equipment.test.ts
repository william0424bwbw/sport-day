import { describe, expect, it } from 'vitest';
import {
  addEquipment,
  countLocationUsage,
  DEFAULT_EQUIPMENT_LOCATIONS,
  equipmentLocationsOf,
  equipmentText,
  formatEquipment,
  groupByLocation,
  hasEquipment,
  moveEquipmentTo,
  parseEquipment,
  removeLocationIn,
  renameLocationIn,
  reorderGroup,
  tallyEquipment,
  toggleEquipment,
} from './equipment';
import { projectSettingsSchema } from './schema';
import type { ScheduleEvent } from './types';

const LOCS = ['發令', '起點', '終點'];

describe('位置積木', () => {
  it('沒設定過用預設；設定過以設定為準（含空清單）', () => {
    expect(equipmentLocationsOf(undefined)).toEqual(DEFAULT_EQUIPMENT_LOCATIONS);
    expect(equipmentLocationsOf({})).toEqual(['發令', '起點', '終點']);
    expect(equipmentLocationsOf({ equipmentLocations: ['檢錄'] })).toEqual(['檢錄']);
    expect(equipmentLocationsOf({ equipmentLocations: [] })).toEqual([]);
  });

  it('設定檢查：位置名稱不能空白、不能有全形冒號', () => {
    expect(projectSettingsSchema.safeParse({ equipmentLocations: ['發令', '起點'] }).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ equipmentLocations: [''] }).success).toBe(false);
    expect(projectSettingsSchema.safeParse({ equipmentLocations: ['起：點'] }).success).toBe(false);
  });
});

describe('拆開與組回器材文字', () => {
  it('冒號前是位置積木才算位置', () => {
    expect(parseEquipment('發令：發令槍', LOCS)).toEqual({ location: '發令', name: '發令槍' });
    expect(parseEquipment(' 終點 ： 碼錶×3 ', LOCS)).toEqual({ location: '終點', name: '碼錶×3' });
    expect(parseEquipment('起跑架', LOCS)).toEqual({ location: '', name: '起跑架' });
  });

  it('舊資料名稱本身有冒號（例如「自訂：大聲公」）不會被誤判', () => {
    expect(parseEquipment('自訂：大聲公', LOCS)).toEqual({ location: '', name: '自訂：大聲公' });
    // 半形冒號不算
    expect(parseEquipment('發令:發令槍', LOCS)).toEqual({ location: '', name: '發令:發令槍' });
    // 冒號後面沒有東西也不算
    expect(parseEquipment('發令：', LOCS)).toEqual({ location: '', name: '發令：' });
    // 位置積木被刪掉時當成一般文字
    expect(parseEquipment('發令：發令槍', ['起點'])).toEqual({ location: '', name: '發令：發令槍' });
  });

  it('名稱中第二個冒號留在名稱裡', () => {
    expect(parseEquipment('終點：自訂：大聲公', LOCS)).toEqual({ location: '終點', name: '自訂：大聲公' });
    expect(formatEquipment({ location: '終點', name: '自訂：大聲公' })).toBe('終點：自訂：大聲公');
  });

  it('組回文字：沒有位置就是原本的名稱', () => {
    expect(formatEquipment({ location: '', name: '起跑架' })).toBe('起跑架');
    expect(formatEquipment({ location: '起點', name: '起跑架' })).toBe('起點：起跑架');
  });
});

describe('分組與顯示', () => {
  const list = ['終點：碼錶×3', '旗子', '發令：發令槍', '起點：起跑架', '發令：旗子', '  '];

  it('先不分位置，再依位置積木順序；組內維持原本順序', () => {
    const groups = groupByLocation(list, LOCS);
    expect(groups.map((g) => g.location)).toEqual(['', '發令', '起點', '終點']);
    expect(groups[1].items.map((i) => [i.name, i.index])).toEqual([['發令槍', 2], ['旗子', 4]]);
  });

  it('一行文字', () => {
    expect(equipmentText(list, LOCS)).toBe('旗子／發令：發令槍、旗子／起點：起跑架／終點：碼錶×3');
    expect(equipmentText(['起跑架', '碼表'], LOCS)).toBe('起跑架、碼表');
    expect(equipmentText([], LOCS)).toBe('');
    expect(equipmentText(undefined, LOCS)).toBe('');
  });
});

describe('加入、點選、移動', () => {
  it('同一個器材可以放在不同位置，同位置不重複', () => {
    let list: string[] = [];
    list = addEquipment(list, LOCS, '發令', '旗子');
    list = addEquipment(list, LOCS, '終點', '旗子');
    list = addEquipment(list, LOCS, '終點', ' 旗子 ');
    list = addEquipment(list, LOCS, '', '旗子');
    expect(list).toEqual(['發令：旗子', '終點：旗子', '旗子']);
    expect(addEquipment(list, LOCS, '起點', '  ')).toEqual(list);
  });

  it('不分位置時直接輸入「終點：碼錶」也算終點', () => {
    const list = addEquipment([], LOCS, '', '終點：碼錶');
    expect(list).toEqual(['終點：碼錶']);
    expect(hasEquipment(list, LOCS, '終點', '碼錶')).toBe(true);
    expect(addEquipment(list, LOCS, '終點', '碼錶')).toEqual(list);
  });

  it('點積木：依目前位置切換，不影響其他位置', () => {
    let list = ['發令：旗子', '終點：旗子'];
    expect(hasEquipment(list, LOCS, '起點', '旗子')).toBe(false);
    list = toggleEquipment(list, LOCS, '終點', '旗子');
    expect(list).toEqual(['發令：旗子']);
    list = toggleEquipment(list, LOCS, '起點', '旗子');
    expect(list).toEqual(['發令：旗子', '起點：旗子']);
  });

  it('組內調整順序：整份清單依分組排好', () => {
    const list = ['終點：碼錶', '發令：發令槍', '旗子', '發令：旗子'];
    expect(reorderGroup(list, LOCS, '發令', ['發令：旗子', '發令：發令槍'])).toEqual(['旗子', '發令：旗子', '發令：發令槍', '終點：碼錶']);
  });

  it('改到別的位置；目標位置已有同名器材時合併', () => {
    const list = ['發令：旗子', '終點：旗子', '起跑架'];
    expect(moveEquipmentTo(list, LOCS, 2, '起點')).toEqual(['發令：旗子', '終點：旗子', '起點：起跑架']);
    expect(moveEquipmentTo(list, LOCS, 0, '')).toEqual(['旗子', '終點：旗子', '起跑架']);
    expect(moveEquipmentTo(list, LOCS, 0, '終點')).toEqual(['終點：旗子', '起跑架']);
    expect(moveEquipmentTo(list, LOCS, 0, '發令')).toEqual(list);
    expect(moveEquipmentTo(list, LOCS, 9, '發令')).toEqual(list);
  });
});

describe('位置積木改名、刪除', () => {
  it('改名：用到的器材跟著改，其他不動', () => {
    const list = ['發令：發令槍', '自訂：大聲公', '終點：碼錶'];
    expect(renameLocationIn(list, LOCS, '發令', '發令台')).toEqual(['發令台：發令槍', '自訂：大聲公', '終點：碼錶']);
    expect(renameLocationIn(['起跑架'], LOCS, '發令', '發令台')).toEqual(['起跑架']);
  });

  it('刪除：用到的器材改成不分位置，同名的合併', () => {
    expect(removeLocationIn(['旗子', '發令：旗子', '發令：發令槍', '終點：碼錶'], LOCS, '發令')).toEqual(['旗子', '發令槍', '終點：碼錶']);
  });

  it('幾筆賽程用到某個位置', () => {
    const evs = [{ equipment: ['發令：旗子', '發令：槍'] }, { equipment: ['旗子'] }, { equipment: ['終點：旗子', '發令：x'] }] as ScheduleEvent[];
    expect(countLocationUsage(evs, LOCS, '發令')).toBe(2);
    expect(countLocationUsage(evs, LOCS, '起點')).toBe(0);
  });
});

describe('器材總表合計', () => {
  it('同一器材跨位置合計，附位置明細與用在哪些項目', () => {
    const t = tallyEquipment(
      [
        { label: '60M', equipment: ['終點：碼錶', '發令：旗子', '終點：旗子', '起跑架'] },
        { label: '100M', equipment: ['終點：碼錶', '旗子'] },
        { label: '跳遠', equipment: [] },
      ],
      LOCS,
    );
    expect(t.map((x) => x.name)).toEqual(['碼錶', '旗子', '起跑架']);
    expect(t[0]).toEqual({
      name: '碼錶',
      total: 2,
      byLocation: [{ location: '終點', count: 2 }],
      uses: [{ label: '60M', locations: ['終點'] }, { label: '100M', locations: ['終點'] }],
    });
    expect(t[1].total).toBe(3);
    expect(t[1].byLocation).toEqual([{ location: '', count: 1 }, { location: '發令', count: 1 }, { location: '終點', count: 1 }]);
    expect(t[1].uses).toEqual([{ label: '60M', locations: ['發令', '終點'] }, { label: '100M', locations: [''] }]);
  });
});
