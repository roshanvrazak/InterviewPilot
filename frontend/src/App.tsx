import React, { useState } from 'react';
import { HomePage, SetupDraft } from './pages/HomePage';
import { InterviewPage } from './pages/InterviewPage';
import { MicCheckPage } from './pages/MicCheckPage';
import { ScorecardPage } from './pages/ScorecardPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ConfirmDialog } from './components/ConfirmDialog';

export type WorkspacePage = 'home' | 'interview' | 'mic-check' | 'scorecard' | 'auth' | 'dashboard';

function MainApp() {
  const [page, setPage] = useState<WorkspacePage>('home');
  const [draft, setDraft] = useState<SetupDraft>({ roleId: '', difficulty: 'Medium', jobDescription: '', selectedVoice: 'Kore', uploadStatus: '' });
  const { roleId, difficulty, jobDescription, selectedVoice } = draft;
  const [scorecard, setScorecard] = useState<any>(null);
  const { isAuthenticated, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  // Single internal-navigation seam. The recovery slice will attach its
  // active-practice confirmation/lifecycle owner here.
  const [pendingNavigation, setPendingNavigation] = useState<{ destination: WorkspacePage; signOut?: boolean } | null>(null);
  const [practiceGuarded, setPracticeGuarded] = useState(false);
  const navigateTo = (destination: WorkspacePage, signOut = false) => {
    if (page === 'interview' && practiceGuarded) { setPendingNavigation({ destination, signOut }); return; }
    if (signOut) logout();
    setPage(destination);
  };
  const practiceActive = ['home', 'mic-check', 'interview', 'scorecard'].includes(page);

  return (
    <div className="workspace">
      {pendingNavigation && <ConfirmDialog title="Leave this Practice Interview?" confirmLabel="Leave interview"
        onCancel={() => setPendingNavigation(null)} onConfirm={() => {
          if (pendingNavigation.signOut) logout();
          setPage(pendingNavigation.destination); setPendingNavigation(null);
        }}>Leaving stops your microphone and disconnects practice. Feedback will not be prepared. Your setup is kept.</ConfirmDialog>}
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="workspace-header">
        <div className="workspace-bar">
          <button className="brand" onClick={() => navigateTo('home')} aria-label="InterviewPilot Practice">
            InterviewPilot
          </button>
          <nav aria-label="Workspace" className="workspace-nav">
            <button className="nav-control" aria-current={practiceActive ? 'page' : undefined} onClick={() => navigateTo('home')}>Practice</button>
            <button className="nav-control" aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => navigateTo('dashboard')}>Progress</button>
          </nav>
          <div className="workspace-actions">
            {isAuthenticated ? (
              <button className="nav-control" onClick={() => navigateTo('home', true)}>Sign out</button>
            ) : (
              <button className="nav-control" aria-current={page === 'auth' ? 'page' : undefined} onClick={() => navigateTo('auth')}>Sign in</button>
            )}
            <button className="nav-control" onClick={toggleTheme} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        {page === 'home' && <>
          <section className="workspace-intro">
            <h1>Practice</h1>
            <p>Prepare for your next interview. Choose a role, then adjust your settings.</p>
            {!isAuthenticated && <p className="history-note">Practice as a guest. Saved history requires sign-in. Guest interviews are not added to an account later.</p>}
          </section>
          <HomePage draft={draft} onChange={change => setDraft(previous => ({ ...previous, ...change }))} onContinue={() => setPage('mic-check')} />
        </>}
        {page === 'mic-check' && <MicCheckPage roleId={roleId} difficulty={difficulty} jobDescription={jobDescription} selectedVoice={selectedVoice} onStartInterview={() => setPage('interview')} onBack={() => navigateTo('home')} />}
        {page === 'interview' && <InterviewPage roleId={roleId} difficulty={difficulty} jobDescription={jobDescription} selectedVoice={selectedVoice} onGuardChange={setPracticeGuarded} onBack={() => navigateTo('home')} onScorecard={data => { setPendingNavigation(null); setPracticeGuarded(false); setScorecard(data); setPage('scorecard'); }} />}
        {page === 'scorecard' && <>
          {isAuthenticated && scorecard?.historySaved === false && <p role="status" className="surface p-4 mb-4">Your feedback is ready, but could not be saved to history. You can review and download it here.</p>}
          <ScorecardPage scorecard={scorecard} hadJobDescription={Boolean(jobDescription.trim())} onRestart={() => navigateTo('home')} />
        </>}
        {page === 'auth' && <AuthPage onLoginSuccess={() => navigateTo('home')} onReturnToPractice={() => navigateTo('home')} />}
        {page === 'dashboard' && (isAuthenticated
          ? <DashboardPage onLoginPrompt={() => navigateTo('auth')} onGoToHome={() => navigateTo('home')} />
          : <section className="workspace-intro">
              <h1>Progress</h1>
              <p>Saved history requires sign-in.</p>
              <p>Guest Practice Interviews are not added to an account later. You can keep practicing without an account.</p>
              <div className="flex flex-wrap gap-3 mt-6">
                <button className="btn-primary" onClick={() => navigateTo('auth')}>Sign in to view history</button>
                <button className="btn-secondary" onClick={() => navigateTo('home')}>Continue as guest</button>
              </div>
            </section>)}
      </main>
    </div>
  );
}

export default function App() {
  return <ThemeProvider><AuthProvider><MainApp /></AuthProvider></ThemeProvider>;
}
