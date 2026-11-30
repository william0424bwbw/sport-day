import { describe, expect, it } from 'vitest';
import type { Venue } from './types';
import {
  aspectChanged,
  checkInMapSource,
  checkInMapVenueOrder,
  checkInPlaceOf,
  checkInPlaceVenueId,
  classAreaSource,
  classAreasOf,
  defaultCheckInPlace,
  markersOnMap,
  validMarker,
  venueCheckInPlace,
  venueMapSource,
  type MapAvailability,
} from './venueInfo';

const venues: Venue[] = [
  { id: 'A', name: '田徑場', checkInPlace: '司令台左側' },
  { id: 'B', name: '跳遠沙坑' },
  { id: 'C', name: '風雨球場', checkInPlace: '  川堂  ' },
];

describe('檢錄地點', () => {
  it('賽程沒有指定時用場地的檢錄地點', () => {
    expect(checkInPlaceOf({ venueIds: ['A'] }, venues)).toBe('司令台左側');
    expect(checkInPlaceVenueId({ venueIds: ['A'] }, venues)).toBe('A');
  });

  it('多個場地：用第一個有填檢錄地點的場地', () => {
    expect(checkInPlaceOf({ venueIds: ['B', 'C', 'A'] }, venues)).toBe('川堂');
    expect(checkInPlaceVenueId({ venueIds: ['B', 'C', 'A'] }, venues)).toBe('C');
    expect(defaultCheckInPlace({ venueIds: ['B', 'A'] }, venues)).toBe('司令台左側');
  });

  it('賽程另外指定時用賽程的（空白、只有空格 = 用場地的）', () => {
    expect(checkInPlaceOf({ venueIds: ['A'], checkInPlace: '穿堂前' }, venues)).toBe('穿堂前');
    expect(checkInPlaceOf({ venueIds: ['A'], checkInPlace: '   ' }, venues)).toBe('司令台左側');
    expect(checkInPlaceOf({ venueIds: ['A'], checkInPlace: '' }, venues)).toBe('司令台左側');
  });

  it('賽程另外指定的地點：和某個場地的檢錄地點相同時才有檢錄處地圖', () => {
    expect(checkInPlaceVenueId({ venueIds: ['A'], checkInPlace: '穿堂前' }, venues)).toBeNull();
    expect(checkInPlaceVenueId({ venueIds: ['B', 'C'], checkInPlace: '川堂' }, venues)).toBe('C');
  });

  it('都沒有填 = 空字串；找不到的場地略過', () => {
    expect(checkInPlaceOf({ venueIds: ['B'] }, venues)).toBe('');
    expect(checkInPlaceOf({ venueIds: ['X'] }, venues)).toBe('');
    expect(checkInPlaceOf({ venueIds: [] }, venues)).toBe('');
    expect(checkInPlaceVenueId({ venueIds: ['B'] }, venues)).toBeNull();
    expect(venueCheckInPlace(undefined)).toBe('');
    expect(venueCheckInPlace({ id: 'Z', name: 'Z', checkInPlace: 123 as unknown as string })).toBe('');
  });

  it('找場地檢錄處地圖的順序：提供檢錄地點的場地優先，其次依賽程的場地', () => {
    expect(checkInMapVenueOrder({ venueIds: ['B', 'C', 'A'] }, venues)).toEqual(['C', 'B', 'A']);
    // 賽程另外指定地點（不是任何場地的）：依賽程的場地順序
    expect(checkInMapVenueOrder({ venueIds: ['B', 'A', 'X'], checkInPlace: '穿堂前' }, venues)).toEqual(['B', 'A']);
    expect(checkInMapVenueOrder({ venueIds: [] }, venues)).toEqual([]);
  });
});

describe('校園地圖上的圈', () => {
  const marker = (mapId: string, x = 0.5) => ({ mapId, x, y: 0.5, r: 0.05 });
  const has = (maps: string[], venueImgs: string[] = [], eventImgs: string[] = []): MapAvailability => ({
    baseMap: (id) => maps.includes(id),
    venueImage: (venueId, kind) => venueImgs.includes(`${venueId}:${kind}`),
    eventImage: (id) => eventImgs.includes(id),
  });
  const vs: Venue[] = [
    { id: 'A', name: '田徑場', checkInPlace: '司令台左側', mapMarker: marker('m1'), checkInMarker: marker('m1', 0.2) },
    { id: 'B', name: '沙坑' },
  ];

  it('圈的格式與底圖檢查', () => {
    expect(validMarker(marker('m1'), has(['m1']))).toBe(true);
    expect(validMarker(marker('m1'), has([]))).toBe(false);
    expect(validMarker({ mapId: 'm1', x: 2, y: 0.5, r: 0.05 }, has(['m1']))).toBe(false);
    expect(validMarker({ mapId: 'm1', x: 0.5, y: 0.5, r: 0 }, has(['m1']))).toBe(false);
    expect(validMarker(null, has(['m1']))).toBe(false);
  });

  it('場地地圖：圈優先，其次上傳的圖；底圖被刪掉時改用上傳的圖', () => {
    expect(venueMapSource(vs[0], has(['m1'], ['A:venue']))).toEqual({ type: 'marker', marker: marker('m1') });
    expect(venueMapSource(vs[0], has([], ['A:venue']))).toEqual({ type: 'venueImage', venueId: 'A', kind: 'venue' });
    expect(venueMapSource(vs[1], has(['m1']))).toBeNull();
    expect(venueMapSource(undefined, has(['m1']))).toBeNull();
  });

  it('檢錄處地圖：賽程的圈 → 賽程上傳的圖 → 場地的圈 → 場地上傳的圖', () => {
    const ev = { id: 'e1', venueIds: ['B', 'A'], checkInMarker: marker('m2') };
    expect(checkInMapSource(ev, vs, has(['m1', 'm2'], [], ['e1']))).toEqual({ type: 'marker', marker: marker('m2') });
    expect(checkInMapSource(ev, vs, has(['m1'], [], ['e1']))).toEqual({ type: 'eventImage', eventId: 'e1' });
    expect(checkInMapSource(ev, vs, has(['m1'], ['A:checkin']))).toEqual({ type: 'marker', marker: marker('m1', 0.2) });
    expect(checkInMapSource(ev, vs, has([], ['A:checkin']))).toEqual({ type: 'venueImage', venueId: 'A', kind: 'checkin' });
    expect(checkInMapSource(ev, vs, has([]))).toBeNull();
    // 提供檢錄地點的場地優先
    expect(checkInMapSource({ id: 'e2', venueIds: ['B', 'A'] }, vs, has([], ['A:checkin', 'B:checkin']))).toEqual({
      type: 'venueImage',
      venueId: 'A',
      kind: 'checkin',
    });
  });

  it('用到某張地圖的圈、長寬比變化', () => {
    const refs = markersOnMap('m1', vs, [{ id: 'e1', checkInMarker: marker('m1') }, { id: 'e2', checkInMarker: marker('m2') }, { id: 'e3' }]);
    expect(refs.map((r) => `${r.owner}:${r.id}:${r.field}`)).toEqual(['venue:A:mapMarker', 'venue:A:checkInMarker', 'event:e1:checkInMarker']);
    expect(aspectChanged(0.75, 0.76)).toBe(false);
    expect(aspectChanged(0.75, 0.8)).toBe(true);
    expect(aspectChanged(null, 0.8)).toBe(false);
  });
});

describe('各班休息區', () => {
  const m = { mapId: 'm1', x: 0.2, y: 0.3, r: 0.04 };
  it('classAreasOf 只留三碼班級、格式正確的圈', () => {
    expect(classAreasOf(undefined)).toEqual({});
    expect(classAreasOf({ classAreas: [m] })).toEqual({});
    expect(classAreasOf({ classAreas: { 601: m, 6: m, 602: { ...m, x: 2 }, 603: 'x' } })).toEqual({ 601: m });
  });
  it('classAreaSource：沒選班、沒標、底圖刪掉 = null', () => {
    const settings = { classAreas: { 601: m } };
    expect(classAreaSource(settings, '601', { baseMap: () => true })).toEqual({ type: 'marker', marker: m });
    expect(classAreaSource(settings, null, { baseMap: () => true })).toBeNull();
    expect(classAreaSource(settings, '602', { baseMap: () => true })).toBeNull();
    expect(classAreaSource(settings, '601', { baseMap: () => false })).toBeNull();
  });
  it('markersOnMap 也列出這張圖上的休息區', () => {
    const refs = markersOnMap('m1', [], [], { 601: m, 602: { ...m, mapId: 'm2' } });
    expect(refs).toEqual([{ owner: 'class', field: 'classArea', id: '601', marker: m }]);
  });
});
