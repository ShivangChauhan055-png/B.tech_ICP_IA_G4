import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import { useGame } from '../live.js';
import { Status } from '../ui.jsx';

const symbols = ['▲', '◆', '●', '✦'];
const colors = ['coral', 'blue', 'lime', 'violet'];
const phaseLabel = { LOBBY: 'Lobby', QUESTION: 'Question', REVEAL: 'Answer reveal', LEADERBOARD: 'Leaderboard', PODIUM: 'Podium', ENDED: 'Game ended' };

function Timer({ game }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(tick);
  }, []);
  const remaining = Math.max(0, game.deadlineAt - (game.paused ? game.pausedAt : now + game.offset));
  const ratio = Math.min(1, remaining / (game.question.timeLimit * 1000));
  return <div className="timer" aria-label={`${Math.ceil(remaining / 1000)} seconds remaining`}>
    <svg viewBox="0 0 48 48" aria-hidden="true"><circle className="track" cx="24" cy="24" r="20" />
      <circle className="progress" cx="24" cy="24" r="20" pathLength="100" strokeDasharray={`${ratio * 100} 100`} /></svg>
    <span>{Math.ceil(remaining / 1000)}</span>
  </div>;
}

function Leaderboard({ rows = [] }) {
  return <ol className="leaderboard">{rows.map(({ id, nickname, score, rank, delta }) => <li key={id}>
    <b>#{rank}</b><span>{nickname}</span>{delta !== 0 && <small className={delta > 0 ? 'gained' : 'lost'} aria-label={`${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta)} places`}>{delta > 0 ? '+' : '−'}{Math.abs(delta)}</small>}
    <strong>{score.toLocaleString()}</strong></li>)}</ol>;
}

function Podium({ rows = [] }) {
  if (!rows.length) return <Status message="No players finished this game." />;
  return <div className="podium">{rows.map(({ id, nickname, score, rank }) => <article key={id} data-rank={rank}>
    <strong>#{rank}</strong><h3>{nickname}</h3><p>{score.toLocaleString()} pts</p></article>)}</div>;
}

function Reveal({ game }) {
  const { question, reveal } = game;
  return <div className="reveal">
    <h2>{question.text}</h2>
    <p>{reveal.submitted} submitted{question.type !== 'POLL' && ` · ${reveal.correctCount} correct`}</p>
    {question.type === 'TYPE_ANSWER' ? <div className="panel">Accepted answers: {reveal.accepted.join(', ')}</div> :
      <div className="chart">{question.options.map((option, index) => {
        const count = reveal.distribution[option.id] || 0;
        const correct = reveal.correctIds.includes(option.id);
        return <div className="chart-row" key={option.id}>
          <div><span>{option.text}{correct && ' ✓'}</span><strong>{count}</strong></div>
          <progress className={colors[index]} value={count} max={reveal.submitted || 1} aria-label={option.text} />
        </div>;
      })}</div>}
  </div>;
}

function Lobby({ game, command, disabled }) {
  const joinUrl = new URL(`/join/${game.pin}`, window.location.origin).href;
  const [editing, setEditing] = useState(null);
  const [nickname, setNickname] = useState('');
  const [copied, setCopied] = useState(false);
  return <>
    <div className="lobby-banner"><div><div className="eyebrow">JOIN WITH GAME PIN</div>
      <div className="projector-pin">{game.pin.slice(0, 3)} {game.pin.slice(3)}</div>
      <p>Scan the QR code or enter this PIN at <Link to="/">{window.location.host}</Link>.</p>
      <button disabled={disabled} onClick={() => command('lock', { locked: !game.locked })}>{game.locked ? 'Unlock lobby' : 'Lock lobby'}</button>
      <button className="quiet" onClick={async () => {
        try { await navigator.clipboard.writeText(joinUrl); setCopied(true); }
        catch { setCopied(false); }
      }}>{copied ? 'Copied!' : 'Copy join link'}</button>
    </div><a className="qr" href={joinUrl} aria-label="Open the join link"><QRCodeCanvas value={joinUrl} size={150} marginSize={2} /></a></div>
    <div className="lobby-title"><h2>{game.players.length} joined</h2><span>{game.locked ? 'Lobby locked' : 'Lobby open'}</span></div>
    <div className="player-list">{game.players.map(player => <article className="panel" key={player.id}>
      <strong>{player.nickname}</strong><small>{player.connected ? 'Connected' : 'Offline'}</small>
      {editing === player.id ? <form className="button-row" onSubmit={async event => {
        event.preventDefault();
        if (await command('rename', { playerId: player.id, nickname })) setEditing(null);
      }}><input aria-label="New nickname" required minLength="2" maxLength="15" value={nickname} onChange={event => setNickname(event.target.value)} />
        <button disabled={disabled}>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></form>
        : <div className="button-row"><button className="quiet" disabled={disabled} onClick={() => { setEditing(player.id); setNickname(player.nickname); }}>Rename</button>
          <button className="quiet" disabled={disabled} onClick={() => command('kick', { playerId: player.id })}>Remove</button></div>}
    </article>)}</div>
  </>;
}

export function HostGame() {
  const { pin } = useParams();
  const { game, connection, error, send } = useGame(pin, 'host');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  if (connection === 'failed') return <div className="container"><Status message={error} error /><Link to="/host/quizzes">Back to quizzes</Link></div>;
  if (!game) return <div className="container"><Status message={error || 'Connecting to the game…'} /></div>;
  const disabled = busy || connection !== 'ready';
  async function command(action, data) {
    setBusy(true);
    setActionError('');
    try { await send(`host:${action}`, { revision: game.revision, ...data }); return true; }
    catch (cause) { setActionError(cause.message); return false; }
    finally { setBusy(false); }
  }
  const { phase, question } = game;
  const finished = ['PODIUM', 'ENDED'].includes(phase);
  return <section className="container projector">
    <div className="projector-header"><div><div className="eyebrow">{phaseLabel[phase]}</div><h1>{game.title}</h1></div>
      <div className="button-row">
        {phase === 'LOBBY' && <button className="primary" disabled={disabled || !game.players.length || Boolean(game.pendingJoins)} onClick={() => command('start')}>Start game</button>}
        {phase === 'QUESTION' && <button disabled={disabled} onClick={() => command('skip')}>Reveal now</button>}
        {['REVEAL', 'LEADERBOARD'].includes(phase) && <button className="primary" disabled={disabled} onClick={() => command('next')}>
          {phase === 'LEADERBOARD' ? 'Next question' : question.index + 1 === question.total ? 'Show podium' : 'Show leaderboard'}</button>}
        {phase !== 'ENDED' && <button className="quiet" disabled={disabled} onClick={() => command('end')}>End game</button>}
        {finished && game.reportReady && <Link className="button primary" to={`/host/reports/${game.gameId}`}>Open report</Link>}
      </div>
    </div>
    {connection !== 'ready' && <Status message={error || 'Reconnecting to the room…'} />}
    {game.paused && <Status message="Game paused while the host reconnects." />}
    {actionError && <Status message={actionError} error />}
    {phase === 'LOBBY' && <Lobby game={game} command={command} disabled={disabled} />}
    {phase === 'QUESTION' && <div className="question-screen">
      <div className="question-meta"><span>Question {question.index + 1} of {question.total}</span><Timer game={game} /><span>{game.answerCount || 0} answered</span></div>
      <h2>{question.text}</h2>{question.image && <img className="question-image" src={question.image} alt="Question illustration" />}
      {question.type === 'TYPE_ANSWER' && <p>Type your answer on your device.</p>}
      <div className="answer-grid">{question.options.map((option, index) => <div className={`answer ${colors[index]}`} key={option.id}><span>{symbols[index]}</span>{option.text}</div>)}</div>
    </div>}
    {phase === 'REVEAL' && <Reveal game={game} />}
    {phase === 'LEADERBOARD' && <Leaderboard rows={game.leaderboard} />}
    {finished && <><Podium rows={game.podium} />{!game.reportReady && <Status message="Saving the final results…" />}</>}
  </section>;
}

function AnswerForm({ question, disabled, onSubmit }) {
  const [text, setText] = useState('');
  const [selected, setSelected] = useState([]);
  if (question.type === 'TYPE_ANSWER') return <form onSubmit={event => { event.preventDefault(); onSubmit({ text }); }}>
    <label>Your answer<input value={text} onChange={event => setText(event.target.value)} maxLength={120} required disabled={disabled} /></label>
    <button className="primary" disabled={disabled || !text.trim()}>Submit answer</button>
  </form>;
  const multi = question.type === 'MULTI';
  return <>
    <div className="answer-grid player-answers">{question.options.map((option, index) =>
      <button className={`answer ${colors[index]}`} key={option.id} type="button" disabled={disabled}
        aria-label={`Option ${index + 1}, ${['triangle', 'diamond', 'circle', 'star'][index]}`}
        aria-pressed={multi ? selected.includes(option.id) : undefined}
        onClick={() => multi ? setSelected(items => items.includes(option.id) ? items.filter(id => id !== option.id) : [...items, option.id]) :
          onSubmit({ optionIds: [option.id] })}>{symbols[index]}</button>)}</div>
    {multi && <button className="primary" disabled={disabled || !selected.length} onClick={() => onSubmit({ optionIds: selected })}>Submit selections</button>}
  </>;
}

function PlayerQuestion({ game, disabled, submit }) {
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  async function answer(value) {
    setPending(true);
    setError('');
    try { await submit('answer:submit', { ...value, questionIndex: game.questionIndex }); setConfirmed(true); }
    catch (cause) {
      if (cause.code === 'ALREADY_ANSWERED') setConfirmed(true);
      else setError(cause.message);
    } finally { setPending(false); }
  }
  return <>
    <div className="question-meta"><span>Question {game.question.index + 1} of {game.question.total}</span><Timer game={game} /></div>
    {game.player.answered || confirmed ? <div className="panel player-message"><strong>Answer locked in</strong><p>Waiting for the other players.</p></div>
      : <><h1>{game.question.type === 'TYPE_ANSWER' ? 'Type your answer' : 'Choose your answer'}</h1>
        <AnswerForm question={game.question} disabled={disabled || pending || game.paused} onSubmit={answer} />
        {pending && <Status message="Submitting answer…" />}</>}
    {error && <Status message={error} error />}
  </>;
}

export function Play() {
  const [params] = useSearchParams();
  const pin = /^\d{6}$/.test(params.get('pin') || '') ? params.get('pin') : '';
  let session;
  try { session = JSON.parse(localStorage.getItem(`relay-player-${pin}`)); } catch { session = null; }
  const { game, connection, error, send } = useGame(pin, 'player', session?.playerToken);
  if (!session || connection === 'failed') return <div className="centered"><div className="panel auth-form">
    <Status message={error || 'Join a game with your host’s PIN first.'} error={Boolean(error)} /><Link to={pin ? `/join/${pin}` : '/'}>Join a game</Link></div></div>;
  if (!game) return <div className="container"><Status message={error || 'Connecting to the game…'} /></div>;
  const { player, phase } = game;
  const result = player.result;
  return <section className="container phone">
    <div className="player-tag"><b>{player.nickname}</b><span>{player.score.toLocaleString()} pts</span></div>
    {connection !== 'ready' && <Status message={error || 'Reconnecting…'} />}
    {game.paused && <Status message="Paused. Waiting for the host to reconnect." />}
    {phase === 'LOBBY' && <div className="panel player-message"><span className="waiting-symbol" aria-hidden="true">✦</span><h1>You’re in!</h1><p>Waiting for the host to start {game.title}.</p></div>}
    {phase === 'QUESTION' && <PlayerQuestion key={game.questionIndex} game={game} disabled={connection !== 'ready'} submit={send} />}
    {phase === 'REVEAL' && <div className="panel player-message" aria-live="polite">
      <h1>{!result ? 'Answer reveal' : result.missed ? 'Time’s up' : result.correct === null ? 'Vote recorded' : result.correct ? 'Correct!' : 'Incorrect'}</h1>
      {result && <p>+{result.points} pts · Streak {result.streak}</p>}
    </div>}
    {phase === 'LEADERBOARD' && <><h1>Leaderboard</h1><Leaderboard rows={game.leaderboard} /></>}
    {['PODIUM', 'ENDED'].includes(phase) && <><h1>Final results</h1>
      {player.final && <div className="panel player-message"><strong>#{player.final.rank}</strong><p>{player.final.score.toLocaleString()} pts</p></div>}
      <Podium rows={game.podium} /><Link to="/">Join another game</Link>
    </>}
  </section>;
}
