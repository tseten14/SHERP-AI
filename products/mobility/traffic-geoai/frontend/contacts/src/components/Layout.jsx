import { Outlet, Link, useNavigate } from 'react-router-dom';
import { auth } from '../api';

export default function Layout() {
  const navigate = useNavigate();

  async function logout() {
    try {
      await auth.logout();
    } catch {
      /* still navigate */
    }
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="site-header sherp-bar">
        <div className="site-header-inner">
          <Link to="/contacts" className="sherp-brand">
            <span className="sherp-mark" aria-hidden />
            Geocoded Database
          </Link>
          <nav aria-label="Traffic GeoAI">
            <a href={import.meta.env.BASE_URL + "traffic/"} className="sherp-nav-link">Traffic analysis</a>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>Log out</button>
          </nav>
        </div>
      </header>
      <div className="main-shell">
        <Outlet />
      </div>
    </>
  );
}
