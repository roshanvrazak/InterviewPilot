import React, { useState } from 'react';
import { HomePage } from './pages/HomePage';
import { InterviewPage } from './pages/InterviewPage';
import { MicCheckPage } from './pages/MicCheckPage';
import { ScorecardPage } from './pages/ScorecardPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';

export type WorkspacePage = 'home' | 'interview' | 'mic-check' | 'scorecard' | 'auth' | 'dashboard';

function MainApp() {
  const [page, setPage] = useState<WorkspacePage>('home');
  const [roleId, setRoleId] = useState('');
  const [difficulty, setDifficulty] = useState('Medium');
  const [jobDescription, setJobDescription] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('Kore');
  const [scorecard, setScorecard] = useState<any>(null);
  const { isAuthenticated, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  // Single internal-navigation seam. The recovery slice will attach its
  // active-practice confirmation/lifecycle owner here.
  const navigateTo = (destination: WorkspacePage) => setPage(destination);
  const practiceActive = ['home', 'mic-check', 'interview', 'scorecard'].includes(page);

  return (
    <div className="workspace">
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
              <button className="nav-control" onClick={() => { logout(); navigateTo('home'); }}>Sign out</button>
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
            <p>Prepare for your next interview. Choose your settings and a role to continue.</p>
            {!isAuthenticated && <p className="history-note">Practice as a guest. Saved history requires sign-in.</p>}
          </section>
          <HomePage onSelectRole={(id, diff, jd) => {
            setRoleId(id); setDifficulty(diff); setJobDescription(jd); setPage('mic-check');
          }} selectedVoice={selectedVoice} setSelectedVoice={setSelectedVoice} />
        </>}
        {page === 'mic-check' && <MicCheckPage roleId={roleId} selectedVoice={selectedVoice} onStartInterview={() => setPage('interview')} onBack={() => navigateTo('home')} />}
        {page === 'interview' && <InterviewPage roleId={roleId} difficulty={difficulty} jobDescription={jobDescription} selectedVoice={selectedVoice} onScorecard={data => { setScorecard(data); setPage('scorecard'); }} />}
        {page === 'scorecard' && <ScorecardPage scorecard={scorecard} onRestart={() => navigateTo('home')} />}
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
