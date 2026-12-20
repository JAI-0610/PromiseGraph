import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Spinner, Toaster } from './components/ui';
import { currentUser } from './lib/auth';
import { Landing } from './pages/Landing';
import { Dashboard } from './pages/Dashboard';
import { Capture } from './pages/Capture';
import { ConversationReview } from './pages/ConversationReview';
import { Commitments } from './pages/Commitments';
import { Projects } from './pages/Projects';
import { Assistant } from './pages/Assistant';
import { Settings } from './pages/Settings';
import { SignIn } from './pages/SignIn';
import { SignUp } from './pages/SignUp';
import { ProfileCreate } from './pages/ProfileCreate';

// React Flow is the heaviest dependency — load the graph page on demand.
const Graph = lazy(() => import('./pages/Graph').then((m) => ({ default: m.Graph })));

function RequireAuth({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading');
  const location = useLocation();
  useEffect(() => {
    currentUser().then((u) => setState(u ? 'in' : 'out'));
  }, [location.pathname]);
  if (state === 'loading')
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  if (state === 'out') return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

const PageFallback = () => (
  <div className="flex h-64 items-center justify-center">
    <Spinner />
  </div>
);

export function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignUp />} />
        <Route
          path="/profile/create"
          element={
            <RequireAuth>
              <ProfileCreate />
            </RequireAuth>
          }
        />
        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="capture" element={<Capture />} />
          <Route path="conversations/:id" element={<ConversationReview />} />
          <Route path="commitments" element={<Commitments />} />
          <Route
            path="graph"
            element={
              <Suspense fallback={<PageFallback />}>
                <Graph />
              </Suspense>
            }
          />
          <Route path="projects" element={<Projects />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </>
  );
}
