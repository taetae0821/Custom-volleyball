import { createUserWithEmailAndPassword, signInAnonymously, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { Gender } from '@cv/shared';
import { Button, GENDER_OPTIONS, Segmented } from '../components/ui';
import { api, auth, errorText, usingEmulator } from '../firebase/client';
import { useSession } from '../store/session';

export function AuthPage() {
  const status = useSession((s) => s.status);
  return (
    <div className="auth">
      <section className="auth-hero">
        <h1>한 명씩 영입해,<br />여섯 명으로 이긴다</h1>
        <p>선수를 모아 로테이션을 짜고, 친구와 실시간으로 맞붙는 3D 배구 게임입니다.</p>
        <Link className="btn btn-ghost" to="/practice">가입 없이 연습 경기 해 보기</Link>
      </section>
      <section className="auth-panel">
        {status === 'unconfigured' ? <div className="form"><h2>온라인 기능 준비 중</h2><p>이 빌드에는 Firebase 설정이 없어 로그인과 멀티플레이를 사용할 수 없습니다. 연습 경기는 바로 할 수 있습니다.</p></div>
          : status === 'needsProfile' ? <ProfileForm /> : <LoginForm />}
      </section>
    </div>
  );
}

function LoginForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(errorText(e)); setBusy(false); } };
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => (mode === 'in' ? signInWithEmailAndPassword(auth, email, pw) : createUserWithEmailAndPassword(auth, email, pw))); };
  return (
    <form className="form" onSubmit={submit}>
      <Segmented label="로그인 또는 회원가입" value={mode} options={[{ value: 'in', label: '로그인' }, { value: 'up', label: '회원가입' }]} onChange={setMode} />
      <label>이메일<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>비밀번호<input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" busy={busy}>{mode === 'in' ? '로그인' : '회원가입'}</Button>
      <Button variant="ghost" disabled={busy} onClick={() => void run(() => signInAnonymously(auth))}>게스트로 시작</Button>
      <p className="form-hint">게스트 계정은 이 브라우저에만 저장되며, 로그아웃하면 다시 들어올 수 없습니다.</p>
      {usingEmulator && <p className="form-hint">개발 모드: 로컬 Firebase 에뮬레이터에 연결됩니다.</p>}
    </form>
  );
}

function ProfileForm() {
  const [name, setName] = useState(''); const [gender, setGender] = useState<Gender>('M');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await api.createProfile({ displayName: name, gender }); } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <h2>감독 등록</h2>
      <p>등록하면 게임 머니 12,000과 남자부·여자부 기본 선수단을 드립니다.</p>
      <label>감독 이름<input required minLength={2} maxLength={12} value={name} onChange={(e) => setName(e.target.value)} placeholder="2~12자" /></label>
      <div className="field"><span>주로 플레이할 부문</span><Segmented label="부문" value={gender} options={GENDER_OPTIONS} onChange={setGender} /></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" busy={busy}>선수단 받고 시작하기</Button>
      <Button variant="ghost" onClick={() => void signOut(auth)}>다른 계정으로 로그인</Button>
    </form>
  );
}
