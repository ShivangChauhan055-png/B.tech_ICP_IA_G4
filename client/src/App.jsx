import React from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, Protected, useSession } from './session.jsx';
import { Brand, Status } from './ui.jsx';
import { Account, Join, Landing } from './pages/Access.jsx';
import Quizzes from './pages/Quizzes.jsx';
import Builder from './pages/Builder.jsx';
import { HostGame, Play } from './pages/Live.jsx';
import { Admin, Library, Report } from './pages/Results.jsx';

function Navigation() {
  const { user, signOut } = useSession();
  const { pathname } = useLocation();
  if (pathname === '/play' || pathname.startsWith('/join/')) {
    return <header className="site-nav"><div className="nav-inner"><Brand /></div></header>;
  }
  return <header className="site-nav"><div className="nav-inner"><Brand /><nav aria-label="Main">
    <Link to="/library">Quiz library</Link>
    {user ? <><Link to={user.role === 'ADMIN' ? '/admin' : '/host/quizzes'}>{user.role === 'ADMIN' ? 'Admin' : 'My quizzes'}</Link>
      <button className="nav-signout" onClick={() => signOut().catch(() => {})}>Sign out</button></>
      : <Link className="nav-host" to="/host/login">Host sign in</Link>}
  </nav></div></header>;
}
const host = children => <Protected>{children}</Protected>;

export default function App() {
  return <AuthProvider><Navigation /><main id="main"><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/join/:pin" element={<Join />} />
    <Route path="/play" element={<Play />} />
    <Route path="/host/login" element={<Account key="login" />} />
    <Route path="/host/signup" element={<Account key="signup" signup />} />
    <Route path="/host/quizzes" element={host(<Quizzes />)} />
    <Route path="/host/quizzes/:id/edit" element={host(<Builder />)} />
    <Route path="/host/game/:pin" element={host(<HostGame />)} />
    <Route path="/host/reports/:gameId" element={host(<Report />)} />
    <Route path="/library" element={<Library />} />
    <Route path="/admin" element={<Protected role="ADMIN"><Admin /></Protected>} />
    <Route path="*" element={<div className="container"><Status message="This page could not be found." /><Link to="/">Back to Relay</Link></div>} />
  </Routes></main></AuthProvider>;
}
