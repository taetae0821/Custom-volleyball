import { useState, type FormEvent } from 'react';
import type { RoomSettings } from '@cv/shared';
import { FORMATS, type FormatId } from '@cv/shared/sim';
import { Button, GENDER_OPTIONS, Segmented } from './ui';

const LEVELS = [['0.1', '쉬움'], ['0.4', '보통'], ['0.7', '어려움'], ['1', '최강']] as const;
export function AiLevel({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const near = LEVELS.reduce((a, b) => (Math.abs(Number(b[0]) - value) < Math.abs(Number(a[0]) - value) ? b : a))[0];
  return <div className="field"><span>AI 난이도</span><Segmented label="AI 난이도" value={near} options={LEVELS.map(([v, label]) => ({ value: v, label }))} onChange={(v) => onChange(Number(v))} /></div>;
}
export function FormatSelect({ value, onChange }: { value: FormatId; onChange: (f: FormatId) => void }) {
  return <label>경기 방식<select value={value} onChange={(e) => onChange(e.target.value as FormatId)}>{Object.entries(FORMATS).map(([id, f]) => <option key={id} value={id}>{f.label}</option>)}</select></label>;
}
export function RoomForm({ initial, lockMode, submitLabel, onSubmit }: { initial: RoomSettings; lockMode?: boolean; submitLabel: string; onSubmit: (s: RoomSettings) => Promise<void> }) {
  const [s, set] = useState(initial); const [busy, setBusy] = useState(false);
  const up = (p: Partial<RoomSettings>) => set({ ...s, ...p });
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); await onSubmit(s); setBusy(false); };
  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <label>방 이름<input required maxLength={24} value={s.name} onChange={(e) => up({ name: e.target.value })} /></label>
      {!lockMode && <div className="field"><span>상대</span><Segmented label="상대" value={s.mode} options={[{ value: 'pvp', label: '친구·다른 감독' }, { value: 'ai', label: 'AI 팀' }]} onChange={(mode) => up({ mode })} /></div>}
      <div className="field"><span>부문</span><Segmented label="부문" value={s.gender} options={GENDER_OPTIONS} onChange={(gender) => up({ gender })} /></div>
      <FormatSelect value={s.format} onChange={(format) => up({ format })} />
      {s.mode === 'ai' ? <AiLevel value={s.aiLevel} onChange={(aiLevel) => up({ aiLevel })} /> : <label className="check"><input type="checkbox" checked={s.isPrivate} onChange={(e) => up({ isPrivate: e.target.checked })} />방 목록에 표시하지 않고 코드로만 입장</label>}
      <Button variant="primary" type="submit" busy={busy}>{submitLabel}</Button>
    </form>
  );
}
