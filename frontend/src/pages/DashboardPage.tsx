import { useAuth } from '../context/AuthContext';
import { RecentPractice } from '../components/RecentPractice';

export function DashboardPage({ onLoginPrompt, onGoToHome }: { onLoginPrompt: () => void; onGoToHome: () => void }) {
  const { isAuthenticated } = useAuth();
  return <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
    <header className="mb-6">
      <h1 className="text-2xl sm:text-3xl font-bold">Progress</h1>
      <p className="mt-2 text-[var(--text-secondary)]">Review saved practice and scores from completed interviews.</p>
    </header>
    {isAuthenticated ? <RecentPractice full /> : <div className="surface-elevated rounded-xl p-6">
      <p>Saved history requires sign-in. Guest interviews aren't added to your account later.</p>
      <button className="btn-primary mt-4 px-4 py-2" onClick={onLoginPrompt}>Sign in</button>
    </div>}
    <button className="btn-primary mt-6 px-5 py-3" onClick={onGoToHome}>Start practice</button>
  </div>;
}
