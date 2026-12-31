import { useMemo, useState } from 'react';
import { GRADES, GRADE_LABEL, POSITION_LABEL, POSITIONS, SEASONS, TRAIT_IDS, TRAITS, type Gender, type Grade, type PlayerCardDoc, type Position, type TraitId } from '@cv/shared';
import { GENDER_OPTIONS, Segmented } from './ui';

export interface CardFilter { gender: Gender; position: Position | ''; season: string; grade: Grade | ''; trait: TraitId | ''; text: string; sort: 'overall' | 'price' | 'name' }

export function useCardFilter(cards: readonly PlayerCardDoc[], gender: Gender, lockPosition?: Position | '') {
  const [f, setF] = useState<CardFilter>({ gender, position: lockPosition ?? '', season: '', grade: '', trait: '', text: '', sort: 'overall' });
  const list = useMemo(() => cards
    .filter((c) => c.gender === f.gender && (!f.position || c.position === f.position) && (!f.season || c.season === f.season)
      && (!f.grade || c.grade === f.grade) && (!f.trait || c.traits.includes(f.trait)) && (!f.text || c.name.includes(f.text) || c.teamName.includes(f.text)))
    .sort((a, b) => (f.sort === 'name' ? a.name.localeCompare(b.name, 'ko') : f.sort === 'price' ? a.price - b.price : b.overall - a.overall)), [cards, f]);
  return { f, set: (p: Partial<CardFilter>) => setF((o) => ({ ...o, ...p })), list };
}
export function CardFilters({ f, set, count, hideGender }: { f: CardFilter; set: (p: Partial<CardFilter>) => void; count: number; hideGender?: boolean }) {
  return (
    <div className="filters">
      {!hideGender && <Segmented label="부문" value={f.gender} options={GENDER_OPTIONS} onChange={(g) => set({ gender: g })} />}
      <select aria-label="포지션" value={f.position} onChange={(e) => set({ position: e.target.value as Position | '' })}><option value="">모든 포지션</option>{POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABEL[p]}</option>)}</select>
      <select aria-label="등급" value={f.grade} onChange={(e) => set({ grade: e.target.value as Grade | '' })}><option value="">모든 등급</option>{GRADES.map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</select>
      <select aria-label="특성" value={f.trait} onChange={(e) => set({ trait: e.target.value as TraitId | '' })}><option value="">모든 특성</option>{TRAIT_IDS.map((t) => <option key={t} value={t}>{TRAITS[t].label}</option>)}</select>
      <select aria-label="시즌" value={f.season} onChange={(e) => set({ season: e.target.value })}><option value="">모든 시즌</option>{SEASONS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
      <select aria-label="정렬" value={f.sort} onChange={(e) => set({ sort: e.target.value as CardFilter['sort'] })}><option value="overall">능력치 높은 순</option><option value="price">가격 낮은 순</option><option value="name">이름 순</option></select>
      <input type="search" placeholder="선수, 구단 검색" aria-label="선수, 구단 검색" value={f.text} onChange={(e) => set({ text: e.target.value.trim() })} />
      <span className="filters-count">{count}명</span>
    </div>
  );
}
