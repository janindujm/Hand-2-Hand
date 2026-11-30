import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { useAuth } from './lib/auth.jsx';
import Activity from './pages/Activity.jsx';
import Coordinator from './pages/Coordinator.jsx';
import Desk from './pages/Desk.jsx';
import Help from './pages/Help.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Need from './pages/Need.jsx';
import Privacy from './pages/Privacy.jsx';
import Resources from './pages/Resources.jsx';
import Survey from './pages/Survey.jsx';

function ScrollToTop() {
  const { pathname } = useLocation();
  // Block body on purpose: newer browsers return a Promise from scrollTo, and an
  // arrow expression would hand it to React as a "cleanup function", which crashes
  // the next navigation (blank page until refresh).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  const { session } = useAuth();
  if (!session) return <Login />;

  return (
    <Layout>
      <ScrollToTop />
      {session.role === 'coordinator' ? (
        <Routes>
          <Route path="/" element={<Coordinator />} />
          <Route path="/desk" element={<Desk />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/need" element={<Need />} />
          <Route path="/help" element={<Help />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/resources" element={<Resources />} />
          <Route path="/survey" element={<Survey />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </Layout>
  );
}
