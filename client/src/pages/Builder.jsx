import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PageTitle, Status } from '../ui.jsx';

const labels = { MCQ: 'Multiple choice', TRUE_FALSE: 'True / false', TYPE_ANSWER: 'Typed answer', POLL: 'Poll', MULTI: 'Multiple correct' };
const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
const option = (text = '', isCorrect = false) => ({ id: id(), text, isCorrect });

function newQuestion(type = 'MCQ') {
  return {
    id: id(), type, text: '', timeLimit: 20, multiplier: type === 'POLL' ? 0 : 1, image: '', accepted: [],
    options: type === 'TYPE_ANSWER' ? [] : type === 'TRUE_FALSE' ? [option('True', true), option('False')] :
      [option('', type !== 'POLL'), option('', type === 'MULTI')],
  };
}

function validate(question) {
  if (!question.text.trim()) return 'Enter a question.';
  if (!Number.isInteger(question.timeLimit) || question.timeLimit < 5 || question.timeLimit > 120) return 'Set a time limit of 5–120 seconds.';
  if (question.image && !/^https?:\/\//i.test(question.image)) return 'Use an HTTP or HTTPS image URL.';
  if (question.type === 'TYPE_ANSWER') return question.accepted.some(text => text.trim()) ? '' : 'Enter at least one accepted answer.';
  if (question.options.length < 2 || question.options.some(item => !item.text.trim())) return 'Fill in at least two options.';
  const correct = question.options.filter(item => item.isCorrect).length;
  if (question.type === 'MULTI' && correct < 2) return 'Mark at least two options correct.';
  if (['MCQ', 'TRUE_FALSE'].includes(question.type) && correct !== 1) return 'Mark one option correct.';
  return '';
}

function ImageField({ label, value, onChange }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <div className="image-input">
    <label>{label} URL<input maxLength={2048} placeholder="https://" value={value} onChange={event => onChange(event.target.value)} /></label>
    <label className="file-label">{busy ? 'Uploading…' : `Upload ${label.toLowerCase()}`}<input type="file" disabled={busy}
      accept="image/png,image/jpeg,image/webp" onChange={async event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) return setError('Choose an image under 5 MB.');
        setError('');
        setBusy(true);
        const body = new FormData();
        body.set('image', file);
        try { onChange((await api('/uploads/image', { method: 'POST', body })).url); }
        catch (cause) { setError(cause.message); }
        finally { setBusy(false); }
      }} /></label>
    {error && <Status message={error} error />}
  </div>;
}

function QuestionEditor({ question, onChange, onDelete, index, count, move }) {
  const update = fields => onChange({ ...question, ...fields });
  const error = validate(question);
  const isTyped = question.type === 'TYPE_ANSWER';
  const isPoll = question.type === 'POLL';
  const isMulti = question.type === 'MULTI';
  const isBinary = question.type === 'TRUE_FALSE';
  return <article className="panel question-editor">
    <div className="editor-head"><h2>Question {index + 1}</h2><div className="button-row">
      {move && <><button type="button" aria-label="Move question up" disabled={!index} onClick={() => move(index, index - 1)}>Up</button>
        <button type="button" aria-label="Move question down" disabled={index + 1 === count} onClick={() => move(index, index + 1)}>Down</button></>}
      <button type="button" className="quiet" onClick={onDelete}>Remove</button>
    </div></div>
    <div className="form-grid"><label>Question type<select value={question.type} onChange={event => {
      const next = newQuestion(event.target.value);
      update({ type: next.type, multiplier: next.multiplier, accepted: next.accepted, options: next.options });
    }}>{Object.entries(labels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select></label>
      <label>Seconds<input type="number" min={5} max={120} value={question.timeLimit}
        onChange={event => update({ timeLimit: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
      <label>Points<select disabled={isPoll} value={question.multiplier} onChange={event => update({ multiplier: Number(event.target.value) })}>
        <option value="0">None</option><option value="1">Standard</option><option value="2">Double</option></select></label>
    </div>
    <label>Question text<textarea rows={2} maxLength={300} value={question.text} onChange={event => update({ text: event.target.value })} /></label>
    <ImageField key={question.id} label="Question image" value={question.image} onChange={image => update({ image })} />
    {isTyped ? <label>Accepted answers, one per line<textarea rows={3} value={question.accepted.join('\n')} onChange={event => update({ accepted: event.target.value.split('\n') })} /></label>
      : <fieldset><legend>{isPoll ? 'Poll options' : 'Options and answer key'}</legend>
        {question.options.map((item, optionIndex) => <div className="option-editor" key={item.id}>
          {!isPoll && <input aria-label={`Mark option ${optionIndex + 1} correct`} name={`correct-${question.id}`}
            type={isMulti ? 'checkbox' : 'radio'} checked={item.isCorrect} onChange={event => update({
              options: question.options.map(row => ({ ...row, isCorrect: row.id === item.id ? event.target.checked : isMulti && row.isCorrect })),
            })} />}
          <input aria-label={`Option ${optionIndex + 1}`} value={item.text} readOnly={isBinary} maxLength={120} placeholder={`Option ${optionIndex + 1}`}
            onChange={event => update({ options: question.options.map(row => row.id === item.id ? { ...row, text: event.target.value } : row) })} />
          {!isBinary && question.options.length > 2 && <button type="button" className="quiet" aria-label={`Remove option ${optionIndex + 1}`}
            onClick={() => update({ options: question.options.filter(row => row.id !== item.id) })}>Remove</button>}
        </div>)}
        {!isBinary && question.options.length < 4 && <button type="button" onClick={() => update({ options: [...question.options, option()] })}>Add option</button>}
      </fieldset>}
    {error && <Status message={error} error />}
  </article>;
}

function AiDrawer({ onImport, onClose, remaining }) {
  const [source, setSource] = useState('topic');
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(['MCQ']);
  async function generate(event) {
    event.preventDefault();
    if (!selected.length) return setError('Choose at least one question type.');
    const body = new FormData(event.currentTarget);
    body.set('types', selected.join(','));
    setBusy(true);
    setError('');
    try { setDrafts((await api('/ai/generate', { method: 'POST', body })).drafts); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <aside className="ai-drawer panel" aria-label="AI question drafts">
    <div className="editor-head"><h2>Draft with AI</h2><button type="button" onClick={onClose}>Close</button></div>
    <form onSubmit={generate}>
      <label>Source<select value={source} onChange={event => setSource(event.target.value)}><option value="topic">Topic</option><option value="pdf">PDF</option></select></label>
      {source === 'topic' ? <label>Topic<input name="topic" required maxLength={400} placeholder="Operating systems: deadlocks" /></label> :
        <label>Text-based PDF, up to 10 MB<input name="pdf" type="file" accept="application/pdf,.pdf" required /></label>}
      <div className="form-grid"><label>Question count<input name="count" type="number" min={1} max={Math.max(1, Math.min(remaining, 20))} defaultValue={Math.min(5, Math.max(remaining, 1))} required /></label>
        <label>Difficulty<select name="difficulty" defaultValue="medium"><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label></div>
      <fieldset><legend>Question types</legend><div className="button-row">{Object.entries(labels).map(([value, label]) => <label className="check" key={value}>
        <input type="checkbox" checked={selected.includes(value)} onChange={() => setSelected(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value])} />{label}</label>)}</div></fieldset>
      <button className="primary" disabled={busy || remaining <= 0}>{busy ? 'Generating…' : 'Generate drafts'}</button>
    </form>
    {error && <Status message={error} error />}
    {!!drafts.length && <><h3>Review before importing</h3>{drafts.map((question, index) => <QuestionEditor key={question.id} question={question}
      index={index} count={drafts.length} onDelete={() => setDrafts(items => items.filter(item => item.id !== question.id))}
      onChange={next => setDrafts(items => items.map(item => item.id === next.id ? next : item))} />)}
      <button className="primary" disabled={busy || drafts.length > remaining || drafts.some(validate)} onClick={() => onImport(drafts)}>Import {drafts.length} drafts</button></>}
  </aside>;
}

function serialize(quiz) {
  const { title, subject, cover, visibility, questions } = quiz;
  return { title, subject, cover, visibility, questions: questions.map(question => ({
    ...question, accepted: question.accepted.map(text => text.trim()).filter(Boolean),
  })) };
}

export default function Builder() {
  const { id: quizId } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState(null);
  const [saved, setSaved] = useState('');
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(false);
  const queue = useRef(Promise.resolve());
  const drag = useRef(null);
  const path = `/quizzes/${quizId}`;
  useEffect(() => {
    const controller = new AbortController();
    setQuiz(null);
    setSaved('');
    setError('');
    api(path, { signal: controller.signal }).then(data => {
      setQuiz(data);
      setSaved(JSON.stringify(serialize(data)));
    }).catch(cause => { if (cause.name !== 'AbortError') setError(cause.message); });
    return () => controller.abort();
  }, [path]);

  const payload = quiz ? JSON.stringify(serialize(quiz)) : '';
  const valid = Boolean(quiz?.title.trim() && !quiz.questions.some(validate) && (!quiz.cover || /^https?:\/\//i.test(quiz.cover)));
  async function save() {
    setWriting(true);
    setError('');
    const request = queue.current.then(() => api(path, { method: 'PATCH', body: JSON.parse(payload) }));
    queue.current = request.catch(() => {});
    try { await request; setSaved(payload); return true; }
    catch (cause) { setError(cause.message); return false; }
    finally { setWriting(false); }
  }
  useEffect(() => {
    if (!valid || payload === saved) return;
    const timer = setTimeout(save, 850);
    return () => clearTimeout(timer);
  }, [payload, saved, valid]);

  if (!quiz) return <div className="container"><Status message={error || 'Loading quiz…'} error={Boolean(error)} /></div>;
  function update(fields) { setQuiz(value => ({ ...value, ...fields })); }
  function move(from, to) {
    if (from === null || from === to || to < 0 || to >= quiz.questions.length) return;
    setQuiz(current => {
      const questions = [...current.questions];
      questions.splice(to, 0, questions.splice(from, 1)[0]);
      return { ...current, questions };
    });
  }
  async function launch() {
    if (payload !== saved && !await save()) return;
    try {
      const game = await api('/games', { method: 'POST', body: { quizId } });
      navigate(`/host/game/${game.pin}`);
    } catch (cause) { setError(cause.message); }
  }
  return <section className="container builder">
    <Link to="/host/quizzes">My quizzes</Link>
    <PageTitle title="Quiz builder"><div className="button-row">
      <button disabled={!valid || writing || payload === saved} onClick={save}>Save</button>
      <button className="primary" disabled={!valid || writing || !quiz.questions.length} onClick={launch}>Host live</button>
    </div></PageTitle>
    <p className="meta" aria-live="polite">{writing ? 'Saving…' : payload === saved ? 'All changes saved' : valid ? 'Changes pending' : 'Complete the highlighted fields to save'}</p>
    {error && <Status message={error} error />}
    <div className="panel quiz-settings"><div className="form-grid">
      <label>Quiz title<input maxLength={100} value={quiz.title} onChange={event => update({ title: event.target.value })} /></label>
      <label>Subject<input maxLength={80} value={quiz.subject || ''} onChange={event => update({ subject: event.target.value })} /></label>
      <label>Visibility<select value={quiz.visibility} onChange={event => update({ visibility: event.target.value })}><option value="private">Private</option><option value="public">Public</option></select></label>
    </div><ImageField label="Cover image" value={quiz.cover || ''} onChange={cover => update({ cover })} /></div>
    <div className="editor-head builder-tools"><h2>Questions</h2><div className="button-row">
      <button disabled={quiz.questions.length >= 50} onClick={() => update({ questions: [...quiz.questions, newQuestion()] })}>Add question</button>
      <button className="primary" disabled={quiz.questions.length >= 50} onClick={() => setDrawer(true)}>Draft with AI</button>
    </div></div>
    {quiz.questions.map((question, index) => <div key={question.id} onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault(); move(drag.current, index); drag.current = null;
    }}>
      <div className="drag-handle" draggable onDragStart={event => {
        drag.current = index; event.dataTransfer.setData('text/plain', String(index)); event.dataTransfer.effectAllowed = 'move';
      }} onDragEnd={() => { drag.current = null; }}>Drag to reorder</div>
      <QuestionEditor index={index} count={quiz.questions.length} question={question} move={move}
        onChange={next => setQuiz(current => ({ ...current, questions: current.questions.map(item => item.id === next.id ? next : item) }))}
        onDelete={() => update({ questions: quiz.questions.filter(item => item.id !== question.id) })} />
    </div>)}
    {drawer && <AiDrawer onClose={() => setDrawer(false)} remaining={50 - quiz.questions.length} onImport={questions => {
      update({ questions: [...quiz.questions, ...questions] }); setDrawer(false);
    }} />}
  </section>;
}
