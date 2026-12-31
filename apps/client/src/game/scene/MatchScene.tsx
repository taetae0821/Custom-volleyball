import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { clamp, NET_HEIGHT } from '@cv/shared/sim';
import { useMatch } from '../../store/match';
import { cueFor } from '../cue';
import { InputController } from '../input';
import { allPlayers, type MatchSource, type RenderFrame } from '../types';
import { Arena } from './Arena';
import { Ball } from './Ball';
import { Markers } from './Markers';
import { Players } from './Players';

/** 프레임당 1회: 입력 수집 → 전송 → 화면 상태 계산 → 카메라/HUD 갱신 */
function Driver({ source, frame, input, side }: {
  source: MatchSource; frame: RefObject<RenderFrame | null>; input: RefObject<InputController | null>; side: 0 | 1;
}) {
  const { camera, gl } = useThree();
  const tmp = useMemo(() => ({ ray: new THREE.Raycaster(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3(), look: new THREE.Vector3(0, 1.4, 0), want: new THREE.Vector3(), v2: new THREE.Vector2(), hudAt: 0 }), []);
  const roster = useMemo(() => new Map(allPlayers(source.start, side).map((p) => [p.id, p])), [source, side]);

  useEffect(() => {
    const c = new InputController(gl.domElement, side, {
      onSwitch: (slot) => source.switchTo(slot),
      onCycle: (dir) => source.switchTo((useMatch.getState().slot + dir + 6) % 6),
      onAssist: () => { const assist = !useMatch.getState().assist; source.setAssist(assist); useMatch.setState({ assist }); },
      onCamera: () => useMatch.setState((s) => ({ camera: s.camera === 'follow' ? 'broadcast' : 'follow' })),
      onSubs: () => window.dispatchEvent(new Event('cv:subs')),
      onMenu: () => window.dispatchEvent(new Event('cv:menu')),
    });
    input.current = c;
    return () => { c.dispose(); input.current = null; };
  }, [gl, side, source, input]);

  // 다른 useFrame 보다 먼저 실행되어야 하므로 음수 우선순위를 쓴다 (R3F 는 0 이하에서 자동 렌더를 유지)
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const i = input.current;
    if (i) {
      tmp.ray.setFromCamera(tmp.v2.set(i.pointer.x, i.pointer.y), camera);
      if (tmp.ray.ray.intersectPlane(tmp.plane, tmp.hit)) { i.aim.x = clamp(tmp.hit.x, -6, 6); i.aim.z = clamp(tmp.hit.z, -11, 11); }
      else { i.aim.x = clamp(i.pointer.x * 6 * (side === 0 ? 1 : -1), -6, 6); i.aim.z = side === 0 ? -10 : 10; }
      source.sendInput(i.read());
    }
    const f = source.update(performance.now(), dt);
    frame.current = f;
    if (!f.snap) return;

    const s = side === 0 ? 1 : -1;
    const slot = f.snap.controlled[source.start.you] ?? 0;
    const me = f.actors[side][slot];
    const mode = useMatch.getState().camera;
    if (mode === 'follow' && me) {
      const depth = Math.max(me.z * s + 6.6, 11.4);
      tmp.want.set(clamp(me.x, -4, 4) * 0.45, 5.3 + Math.max(0, depth - 12) * 0.14, depth * s);
    } else tmp.want.set(13.5 * s, 7, 3.5 * s);
    const k = 1 - Math.exp(-dt / 0.28);
    camera.position.lerp(tmp.want, k);
    tmp.want.set(clamp(f.ball.x, -5, 5) * 0.4 + (mode === 'follow' ? clamp(me?.x ?? 0, -5, 5) * 0.25 : 0), 1.15 + clamp(f.ball.y - 2, 0, 5) * 0.2, mode === 'follow' ? (me ? clamp(me.z * s - 7, -1.6, 1.2) : -1.6) * s : 0);
    tmp.look.lerp(tmp.want, 1 - Math.exp(-dt / 0.2));
    camera.lookAt(tmp.look);

    const now = performance.now();
    if (now - tmp.hudAt > 50) {
      tmp.hudAt = now;
      const st = useMatch.getState();
      const who = roster.get(st.state?.onCourt[side][slot] ?? '');
      const cue = cueFor(f, side, slot, st.state?.serving ?? 0, who);
      const power = f.snap.serveStage === 'charging' ? Math.round(f.snap.servePower * 50) / 50 : 0;
      if (st.slot !== slot || st.cue !== cue || st.serveStage !== f.snap.serveStage || st.servePower !== power) useMatch.setState({ slot, cue, serveStage: f.snap.serveStage, servePower: power });
    }
  }, -1);
  return null;
}

export function MatchScene({ source, inputRef }: { source: MatchSource; inputRef: RefObject<InputController | null> }) {
  const frame = useRef<RenderFrame | null>(null);
  const { start } = source;
  const side = start.controllers[start.you]?.side ?? 0;
  // 프레임이 떨어지는 컴퓨터에서는 해상도를 단계적으로 낮춘다
  const [dpr, setDpr] = useState(1.75);
  const names = useMemo<[string, string]>(() => [start.teams[0].name, start.teams[1].name], [start]);
  const colors = useMemo<[string, string]>(() => [start.teams[0].color, start.teams[1].color], [start]);
  return (
    <Canvas shadows dpr={[Math.min(dpr, 0.75), dpr]} camera={{ fov: 52, near: 0.1, far: 90, position: [0, 6, side === 0 ? 15 : -15] }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
      <PerformanceMonitor bounds={() => [42, 58]} flipflops={3} onDecline={() => setDpr((d) => Math.max(0.75, d - 0.35))} onFallback={() => setDpr((d) => Math.min(d, 1))} />
      <Driver source={source} frame={frame} input={inputRef} side={side} />
      <Arena side={side} netHeight={NET_HEIGHT[start.gender]} names={names} colors={colors} />
      <Suspense fallback={null}><Players teams={start.teams} gender={start.gender} frame={frame} /></Suspense>
      <Ball frame={frame} />
      <Markers frame={frame} input={inputRef} side={side} index={start.you} />
    </Canvas>
  );
}
