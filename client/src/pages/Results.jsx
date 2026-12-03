import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Pager, PageTitle, Status } from '../ui.jsx';

const percent = value => value === null ? '—' : `${Math.round(value * 100)}%`;

export function Report() {
  const { gameId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api(`/games/${gameId}/report`, { signal: controller.signal }).then(setData)
      .catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    return () => controller.abort();
  }, [gameId]);
  async function download() {
    try {
      const blob = await api(`/games/${gameId}/report.csv`, { blob: true });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `relay-${gameId}.csv`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause.message); }
  }
  return <section className="container">
    <Link to="/host/quizzes">My quizzes</Link>
    <PageTitle title={data?.title || 'Game report'} label="GAME REPORT">{data && <button className="primary" onClick={download}>Export CSV</button>}</PageTitle>
    {error && <Status message={error} error />}
    {!data && !error && <Status message="Loading report…" />}
    {data && <>
      <div className="metrics panel">{[['Players', data.summary.players], ['Questions', data.summary.questions], ['Answers', data.summary.submitted]].map(([label, value]) =>
        <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
      <div className="report-grid"><section className="panel"><h2>Question accuracy</h2>
        <div className="chart">{data.questions.map(question => <div className="chart-row" key={question.index}>
          <div><span>Q{question.index + 1} · {question.text}</span><strong>{percent(question.accuracy)}</strong></div>
          {question.accuracy !== null && <progress value={question.accuracy} max={1} aria-label={question.text} />}
          <small>{question.submitted} answered · {percent(question.participation)} participation</small>
        </div>)}</div></section>
        <section className="panel"><h2>Hardest questions</h2>{data.hardest.length ?
          <ol>{data.hardest.map(question => <li key={question.index}>{question.text} <strong>{percent(question.accuracy)}</strong></li>)}</ol> :
          <p>No scored answers yet.</p>}</section></div>
      <section className="panel"><h2>Player results</h2><div className="table-scroll">
        <table><thead><tr>{['Rank', 'Player', 'Points', 'Answered', 'Correct', 'Response time'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.players.map(row => <tr key={row.rank}><td>{row.rank}</td><th scope="row">{row.nickname}</th><td>{row.score.toLocaleString()}</td>
            <td>{row.answered}</td><td>{row.correct}</td><td>{(row.responseMs / 1000).toFixed(2)} s</td></tr>)}</tbody></table>
      </div></section>
    </>}
  </section>;
}

export function Library() {
  const { user } = useSession();
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api(`/library?${new URLSearchParams({ page, search, subject })}`, { signal: controller.signal }).then(setData)
      .catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    return () => controller.abort();
  }, [page, search, subject]);
  async function copy(quiz) {
    setBusy(quiz._id);
    setError('');
    try { setCopied(await api(`/library/${quiz._id}/copy`, { method: 'POST' })); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(''); }
  }
  return <section className="container"><PageTitle title="Quiz library" />
    <div className="form-grid search"><label>Search<input placeholder="Quiz name or subject" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <label>Filter by subject<input placeholder="Exact subject" value={subject} onChange={event => { setSubject(event.target.value); setPage(1); }} /></label></div>
    {error && <Status message={error} error />}
    {copied && <p className="status">Copied. <Link to={`/host/quizzes/${copied._id}/edit`}>Edit your copy</Link></p>}
    {!data && !error && <Status message="Loading the library…" />}
    {data && !data.items.length && <Status message="No public quizzes found." />}
    <div className="card-grid">{data?.items.map(quiz => <article className="panel quiz-card" key={quiz._id}>
      {quiz.cover && <img className="quiz-cover" src={quiz.cover} alt="" />}
      <div className="meta">{quiz.subject || 'General'}</div><h2>{quiz.title}</h2><p>{quiz.questions.length} questions</p>
      {!!quiz.questions.length && <details><summary>Preview questions</summary><ol>{quiz.questions.map(question => <li key={question.id}>{question.text}</li>)}</ol></details>}
      {user?.role === 'HOST' && <button disabled={Boolean(busy)} onClick={() => copy(quiz)}>Copy to my quizzes</button>}
    </article>)}</div>
    <Pager data={data} page={page} setPage={setPage} />
  </section>;
}

export function Admin() {
  const [metrics, setMetrics] = useState(null);
  const [kind, setKind] = useState('users');
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const update = () => api('/admin/metrics', { signal: controller.signal }).then(setMetrics)
      .catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    update();
    const timer = setInterval(update, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api(`/admin/${kind}?${new URLSearchParams({ page, search })}`, { signal: controller.signal }).then(setData)
      .catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    return () => controller.abort();
  }, [kind, page, search, refresh]);
  async function moderate(row) {
    setBusy(row._id);
    setError('');
    try {
      await api(`/admin/${kind}/${row._id}`, { method: 'PATCH', body: kind === 'users' ? { active: !row.active } : { visibility: 'private' } });
      setRefresh(value => value + 1);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(''); }
  }
  return <section className="container"><PageTitle title="Administration" />
    {error && <Status message={error} error />}
    {metrics && <div className="metrics panel"><div><strong>{metrics.liveGames}</strong><span>Live games</span></div>
      <div><strong>{metrics.playersOnline}</strong><span>Players online</span></div></div>}
    <div className="button-row">{['users', 'quizzes'].map(value => <button className={value === kind ? 'primary' : ''} key={value} onClick={() => {
      if (value === kind) return;
      setKind(value); setPage(1); setSearch(''); setData(null);
    }}>{value === 'users' ? 'Users' : 'Quizzes'}</button>)}</div>
    <input className="search" aria-label={`Search ${kind}`} placeholder={`Search ${kind}`} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
    {!data && !error && <Status message="Loading…"/>}
    {data && !data.items.length && <Status message="No results." />}
    {data && <div className="panel table-scroll"><table><thead><tr><th scope="col">Name</th><th scope="col">Details</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{data.items.map(row => <tr key={row._id}><th scope="row">{row.name || row.title}</th><td>{row.email || row.subject}</td>
        <td>{kind === 'users' ? `${row.role} · ${row.active ? 'Active' : 'Disabled'}` : row.visibility}</td>
        <td>{(kind === 'users' ? row.role === 'HOST' : row.visibility === 'public') && <button disabled={Boolean(busy)} onClick={() => moderate(row)}>
          {kind === 'users' ? (row.active ? 'Disable' : 'Enable') : 'Make private'}</button>}</td></tr>)}</tbody></table></div>}
    <Pager data={data} page={page} setPage={setPage} />
  </section>;
}
