import React from 'react';
import { Link } from 'react-router-dom';

export function Brand() {
  return <Link to="/" className="brand"><span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span>relay<span className="brand-period">.</span></Link>;
}
export function Status({ message, error = false }) {
  return <p className={error ? 'status error' : 'status'} role={error ? 'alert' : 'status'}>{message}</p>;
}
export function PageTitle({ title, children, label }) {
  return <header className="page-title"><div>{label && <div className="eyebrow">{label}</div>}<h1>{title}</h1></div>{children}</header>;
}
export function Pager({ data, page, setPage }) {
  if (!data || data.totalPages < 2) return null;
  return <div className="pager"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
    <span>{page} of {data.totalPages}</span><button disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></div>;
}
