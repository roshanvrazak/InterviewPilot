import { useId } from 'react';
import { useAuth } from '../context/AuthContext';
import { isScore, useProgress, type PracticeHistory } from '../data/progress';

function practiceStatus(status: string | null) {
  if (status === 'completed') return 'Completed';
  // The persisted default "active" does not prove a practice connection is still live.
  if (status === 'active') return 'Incomplete';
  if (status === 'in_progress') return 'In progress';
  if (!status) return 'Status unavailable';
  return status.replaceAll('_', ' ').replace(/^./, character => character.toUpperCase());
}

function PracticeList({ history }: { history: PracticeHistory[] }) {
  return <ul className="divide-y divide-[var(--border-primary)]">
    {history.map(item => {
      const date = item.started_at ? new Date(item.started_at) : null;
      const validDate = date && Number.isFinite(date.getTime());
      return <li key={item.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0 break-words">
          <p className="font-semibold">{item.role_name || 'Role unavailable'}</p>
          <p className="text-sm text-[var(--text-secondary)]">{item.interview_type || 'Interview type unavailable'}</p>
          {validDate
            ? <time className="text-sm text-[var(--text-muted)]" dateTime={item.started_at!}>{date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
            : <p className="text-sm text-[var(--text-muted)]">Date unavailable</p>}
        </div>
        <div className="sm:text-right shrink-0">
          <p className="text-sm text-[var(--text-secondary)]">{practiceStatus(item.status)}</p>
          <p className="font-semibold">{item.status !== 'completed' ? 'Not scored' :
            isScore(item.overall_score) ? `${item.overall_score}/10` : 'Score unavailable'}</p>
        </div>
      </li>;
    })}
  </ul>;
}

/** Used near Practice setup and as the full history view on Progress. No report-detail API is implied. */
export function RecentPractice({ full = false }: { full?: boolean }) {
  const { token, isAuthenticated } = useAuth();
  const { history, analytics, retry } = useProgress(isAuthenticated ? token : null);
  const headingId = useId();
  if (!isAuthenticated) return null; // The workspace owns its guest explanation and sign-in action.
  const unauthorized = history.status === 'unauthorized' || analytics.status === 'unauthorized';

  return <section aria-labelledby={headingId} className="surface-elevated rounded-xl p-4 sm:p-6 text-[var(--text-primary)]">
    <h2 id={headingId} className="text-lg font-semibold">{full ? 'Practice history' : 'Recent practice'}</h2>
    {unauthorized ? <div role="alert" className="mt-4">
      <p>Your saved history is unavailable because your sign-in has expired. Sign out, then sign in again to view it. Guest practice is still available.</p>
      <button className="btn-secondary mt-3 px-4 py-2" onClick={retry}>Retry saved activity</button>
    </div> : <>
      {analytics.status === 'loading' && <p role="status" className="mt-4 text-[var(--text-secondary)]">Loading summary…</p>}
      {analytics.status === 'error' && <div role="alert" className="mt-4">
        <p>Summary unavailable. We couldn't load your completed-interview metrics.</p>
        <button className="btn-secondary mt-2 px-4 py-2" onClick={retry}>Retry summary</button>
      </div>}
      {analytics.status === 'ready' && <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-5">
        <div><dt className="text-sm text-[var(--text-secondary)]">Completed interviews</dt><dd className="text-2xl font-semibold">{analytics.data.total_interviews}</dd></div>
        <div><dt className="text-sm text-[var(--text-secondary)]">Average score</dt><dd className="text-2xl font-semibold">{analytics.data.total_interviews === 0 ? 'No completed interviews yet' :
          isScore(analytics.data.average_score) ? `${analytics.data.average_score}/10` : 'Score unavailable'}</dd></div>
      </dl>}
      {history.status === 'loading' && <p role="status" className="mt-4 text-[var(--text-secondary)]">Loading practice history…</p>}
      {history.status === 'error' && <div role="alert" className="mt-4">
        <p>History unavailable. We couldn't load your saved Practice Interviews.</p>
        <button className="btn-secondary mt-2 px-4 py-2" onClick={retry}>Retry history</button>
      </div>}
      {history.status === 'ready' && (history.data.length
        ? <PracticeList history={full ? history.data : history.data.slice(0, 3)} />
        : <p className="mt-4 text-[var(--text-secondary)]">No saved practice yet. Choose a role and start a Practice Interview. Interviews you take while signed in will appear here.</p>)}
    </>}
  </section>;
}
