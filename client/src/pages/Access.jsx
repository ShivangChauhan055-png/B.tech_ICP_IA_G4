import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Status } from '../ui.jsx';

export function Landing() {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const { user } = useSession();
  function join(event) {
    event.preventDefault();
    if (pin.length !== 6) return setError('Enter the six-digit game PIN.');
    navigate(`/join/${pin}`);
  }
  return <div className="landing">
    <div className="arena-grid" aria-hidden="true" />
    <div className="floating-shape float-one" aria-hidden="true">✦</div>
    <div className="floating-shape float-two" aria-hidden="true">●</div>
    <div className="floating-shape float-three" aria-hidden="true">▲</div>
    <div className="floating-shape float-four" aria-hidden="true">◆</div>
    <div className="hero">
      <div className="eyebrow"><span className="status-dot" /> LIVE QUIZ ARENA</div>
      <h1>Ready to <em>play?</em></h1>
      <p>Join your host’s live quiz from any device.</p>
      <form className="join-card" onSubmit={join}>
        <label htmlFor="landing-pin">Game PIN</label>
        <input id="landing-pin" autoComplete="off" className="pin-input" inputMode="numeric" placeholder="000 000"
          maxLength={7} value={pin.replace(/^(\d{3})(\d)/, '$1 $2')} onChange={event => {
            setPin(event.target.value.replace(/\D/g, '').slice(0, 6)); setError('');
          }} required />
        {error && <Status message={error} error />}
        <button className="primary" type="submit">Join game</button>
      </form>
      <p className="host-link">Running a quiz? <Link to={user?.role === 'HOST' ? '/host/quizzes' : '/host/signup'}>Open host workspace</Link></p>
    </div>
    <footer className="landing-footer"><span>Relay Quiz Arena</span><Link to="/library">Browse the quiz library</Link></footer>
  </div>;
}

export function Join() {
  const { pin } = useParams();
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  if (!/^\d{6}$/.test(pin)) return <Navigate to="/" replace />;
  async function join(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api(`/games/${pin}/join`, { method: 'POST', body: { nickname } });
      localStorage.setItem(`relay-player-${pin}`, JSON.stringify(data));
      navigate(`/play?pin=${pin}`);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <section className="centered"><form className="panel auth-form" onSubmit={join}>
    <div className="eyebrow">ROOM {pin.slice(0, 3)} {pin.slice(3)}</div><h1>Pick a nickname</h1>
    <label>Nickname<input autoComplete="nickname" required minLength={2} maxLength={15} value={nickname}
      onChange={event => setNickname(event.target.value)} placeholder="e.g. Jupiter" /></label>
    {error && <Status message={error} error />}
    <button className="primary" disabled={busy}>{busy ? 'Joining…' : 'Enter lobby'}</button>
    {localStorage.getItem(`relay-player-${pin}`) && <Link to={`/play?pin=${pin}`}>Rejoin as my previous player</Link>}
    <Link to="/">Use another PIN</Link>
  </form></section>;
}

export function Account({ signup = false }) {
  const { user, signIn, message } = useSession();
  const { state } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (user) {
    const destination = typeof state?.returnTo === 'string' && state.returnTo.startsWith('/host/') ? state.returnTo : '/host/quizzes';
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : destination} replace />;
  }
  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { signIn(await api(signup ? '/auth/register' : '/auth/login', { method: 'POST', body: data })); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <section className="centered"><form className="panel auth-form" onSubmit={submit}>
    <div className="eyebrow">HOST WORKSPACE</div><h1>{signup ? 'Create an account' : 'Welcome back'}</h1>
    {signup && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={60} /></label>}
    {message && !signup && <Status message={message} />}
    <label>Email<input name="email" type="email" autoComplete="email" required /></label>
    <label>Password<input name="password" type="password" required minLength={8} maxLength={72}
      autoComplete={signup ? 'new-password' : 'current-password'} /></label>
    {error && <Status message={error} error />}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
    <Link to={signup ? '/host/login' : '/host/signup'}>{signup ? 'Already have an account? Sign in' : 'New host? Create an account'}</Link>
  </form></section>;
}
