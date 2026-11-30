import { Suspense, lazy } from 'react';
import { BigButton } from './components/ui/controls';
import Login from './features/auth/Login';
import Landing from './features/landing/Landing';
import { navigate, usePath } from './router';

// Each area is its own download: an ASHA on a 3G phone never fetches the dashboard or admin code.
const AshaApp = lazy(() => import('./features/asha/AshaApp'));
const Dashboard = lazy(() => import('./features/dashboard/Dashboard'));
const Admin = lazy(() => import('./features/admin/Admin'));
const Demo = lazy(() => import('./features/demo/Demo'));

export default function App() {
  const path = usePath();
  let page;
  if (path === '/login') page = <Login />;
  else if (path === '/asha' || path.startsWith('/asha/')) page = <AshaApp />;
  else if (path === '/dashboard') page = <Dashboard />;
  else if (path === '/admin') page = <Admin />;
  else if (path === '/demo') page = <Demo />;
  else if (path === '/') page = <Landing />;
  else
    page = (
      <div className="shell">
        <h1>?</h1>
        <p className="lead">यह पन्ना नहीं मिला।</p>
        <BigButton icon="home" label="होम" onClick={() => navigate('/')} />
      </div>
    );
  return <Suspense fallback={<p className="lead boot">…</p>}>{page}</Suspense>;
}
