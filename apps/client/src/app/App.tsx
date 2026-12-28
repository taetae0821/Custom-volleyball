import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router';
import { Spinner, Toasts } from '../components/ui';
import { AuthPage } from '../pages/AuthPage';
import { CollectionPage } from '../pages/CollectionPage';
import { FriendsPage } from '../pages/FriendsPage';
import { LineupPage } from '../pages/LineupPage';
import { LobbyPage } from '../pages/LobbyPage';
import { PlayerPage } from '../pages/PlayerPage';
import { PracticePage } from '../pages/PracticePage';
import { ProfilePage } from '../pages/ProfilePage';
import { ResultPage } from '../pages/ResultPage';
import { RoomPage } from '../pages/RoomPage';
import { RoomsPage } from '../pages/RoomsPage';
import { ScoutPage } from '../pages/ScoutPage';
import { connect, disconnect, setNavigator } from '../store/online';
import { useSession } from '../store/session';
import { Shell } from './Shell';

// three.js 는 경기에 들어갈 때만 내려받는다
const MatchPage = lazy(() => import('../pages/MatchPage'));

export function App() {
  const status = useSession((s) => s.status);
  const navigate = useNavigate();
  useEffect(() => { setNavigator((p) => { void navigate(p); }); }, [navigate]);
  useEffect(() => { if (status === 'ready') connect(); if (status === 'signedOut') disconnect(); }, [status]);

  return (
    <>
      <Suspense fallback={<Spinner text="경기장을 준비하는 중" />}>
        <Routes>
          <Route path="/match" element={<MatchPage />} />
          <Route path="/practice" element={<PracticePage />} />
          {status === 'loading' && <Route path="*" element={<Spinner />} />}
          {status !== 'loading' && status !== 'ready' && <Route path="*" element={<AuthPage />} />}
          {status === 'ready' && (
            <Route element={<Shell />}>
              <Route index element={<LobbyPage />} />
              <Route path="scout" element={<ScoutPage />} />
              <Route path="collection" element={<CollectionPage />} />
              <Route path="players/:cardId" element={<PlayerPage />} />
              <Route path="lineup" element={<LineupPage />} />
              <Route path="friends" element={<FriendsPage />} />
              <Route path="rooms" element={<RoomsPage />} />
              <Route path="rooms/:code" element={<RoomPage />} />
              <Route path="result" element={<ResultPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          )}
        </Routes>
      </Suspense>
      <Toasts />
    </>
  );
}
