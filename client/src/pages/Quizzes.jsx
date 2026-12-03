import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Pager, PageTitle, Status } from '../ui.jsx';

export default function Quizzes() {
  const [data, setData] = useState(null);
  const [reports, setReports] = useState(null);
  const [reportPage, setReportPage] = useState(1);
  const [reportError, setReportError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();
    api(`/quizzes?${new URLSearchParams({ page, search })}`, { signal: controller.signal })
      .then(result => {
        if (page > Math.max(1, result.totalPages)) setPage(Math.max(1, result.totalPages));
        else setData(result);
      })
      .catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    return () => controller.abort();
  }, [page, search, refresh]);

  useEffect(() => {
    const controller = new AbortController();
    api(`/games/reports?page=${reportPage}&limit=10`, { signal: controller.signal })
      .then(setReports).catch(cause => { if (cause.name !== 'AbortError') setReportError(cause.message); });
    return () => controller.abort();
  }, [reportPage]);

  async function action(kind, quiz) {
    setBusy(true);
    setError('');
    try {
      if (kind === 'new') {
        const created = await api('/quizzes', { method: 'POST', body: { title: 'Untitled quiz' } });
        navigate(`/host/quizzes/${created._id}/edit`);
      } else if (kind === 'launch') {
        const game = await api('/games', { method: 'POST', body: { quizId: quiz._id } });
        navigate(`/host/game/${game.pin}`);
      } else {
        await api(kind === 'duplicate' ? `/quizzes/${quiz._id}/duplicate` : `/quizzes/${quiz._id}`,
          { method: kind === 'duplicate' ? 'POST' : 'DELETE' });
        setRemove('');
        setRefresh(value => value + 1);
      }
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  return <section className="container">
    <PageTitle title="My quizzes" label="HOST WORKSPACE">
      <button className="primary" disabled={busy} onClick={() => action('new')}>Create quiz</button>
    </PageTitle>
    <input className="search" aria-label="Search your quizzes" placeholder="Search your quizzes" value={search}
      onChange={event => { setSearch(event.target.value); setPage(1); }} />
    {error && <Status message={error} error />}
    {!data && !error && <Status message="Loading quizzes…" />}
    {data && !data.items.length && <div className="panel empty">No quizzes found. Create a quiz or copy one from the <Link to="/library">library</Link>.</div>}
    <div className="card-grid">{data?.items.map(quiz => <article className="panel quiz-card" key={quiz._id}>
      {quiz.cover && <img className="quiz-cover" src={quiz.cover} alt="" />}
      <div className="meta">{quiz.subject || 'General'} · {quiz.visibility}</div><h2>{quiz.title}</h2>
      <p>{quiz.questions.length} {quiz.questions.length === 1 ? 'question' : 'questions'}</p>
      <div className="button-row"><button className="primary" disabled={busy || !quiz.questions.length} onClick={() => action('launch', quiz)}>Host live</button>
        <Link className="button" to={`/host/quizzes/${quiz._id}/edit`}>Edit</Link></div>
      <div className="button-row">
        <button className="quiet" disabled={busy} onClick={() => action('duplicate', quiz)}>Duplicate</button>
        {remove === quiz._id ? <><button className="danger" disabled={busy} onClick={() => action('delete', quiz)}>Confirm delete</button>
          <button className="quiet" onClick={() => setRemove('')}>Cancel</button></>
          : <button className="quiet" onClick={() => setRemove(quiz._id)}>Delete</button>}
      </div>
    </article>)}</div>
    <Pager data={data} page={page} setPage={setPage} />
    <section className="past-games">
      <h2>Game reports</h2>
      {reportError && <Status message={reportError} error />}
      {!reports && !reportError && <Status message="Loading reports…" />}
      {reports && !reports.items.length && <p className="meta">Finished games will appear here.</p>}
      {Boolean(reports?.items.length) && <div className="panel table-scroll"><table>
        <thead><tr><th scope="col">Game</th><th scope="col">PIN</th><th scope="col">Finished</th></tr></thead>
        <tbody>{reports.items.map(game => <tr key={game._id}>
          <th scope="row"><Link to={`/host/reports/${game._id}`}>{game.quiz.title}</Link></th>
          <td>{game.pin}</td><td>{new Date(game.endedAt).toLocaleString()}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pager data={reports} page={reportPage} setPage={setReportPage} />
    </section>
  </section>;
}
