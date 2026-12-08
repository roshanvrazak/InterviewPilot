import React from 'react';
import { RoleCard } from '../components/RoleCard';
import { JDInput } from '../components/JDInput';
import { RecentPractice } from '../components/RecentPractice';

export const roles = [
  { id: 'software_engineer', name: 'Software Engineer', description: 'General technical interview focusing on coding and system design.', type: 'Mixed', icon: '01' },
  { id: 'frontend_developer', name: 'Frontend Developer', description: 'Interview focusing on React, CSS, and web performance.', type: 'Technical', icon: '02' },
  { id: 'product_manager', name: 'Product Manager', description: 'Interview focusing on product strategy and execution.', type: 'Behavioral', icon: '03' },
  { id: 'devops_engineer', name: 'DevOps Engineer', description: 'Interview focusing on infrastructure and automation.', type: 'Technical', icon: '04' },
];

export interface SetupDraft {
  roleId: string;
  difficulty: string;
  jobDescription: string;
  selectedVoice: string;
  uploadStatus: string;
}

interface HomePageProps {
  draft: SetupDraft;
  onChange: (change: Partial<SetupDraft>) => void;
  onContinue: () => void;
}

// Kore and Puck are prebuilt voices supported by the existing Gemini Live
// integration. No audition or personality claims: see tests/README.md sources.
export const HomePage: React.FC<HomePageProps> = ({ draft, onChange, onContinue }) => (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 pb-12 space-y-6">
    <section aria-labelledby="role-heading">
      <h2 id="role-heading" className="text-lg font-bold mb-3">1. Choose a role</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {roles.map(role => <RoleCard key={role.id} {...role} selected={draft.roleId === role.id} onSelect={roleId => onChange({ roleId })} />)}
      </div>
    </section>
    <section className="surface-elevated rounded-xl p-5" aria-labelledby="difficulty-heading">
      <h2 id="difficulty-heading" className="text-lg font-bold mb-3">2. Choose difficulty</h2>
      <div className="flex flex-wrap gap-3">
        {['Easy', 'Medium', 'Hard'].map(difficulty => (
          <button key={difficulty} className={draft.difficulty === difficulty ? 'btn-primary' : 'btn-secondary'}
            aria-pressed={draft.difficulty === difficulty} onClick={() => onChange({ difficulty })}>{difficulty}</button>
        ))}
      </div>
    </section>
    <section aria-labelledby="jd-heading">
      <h2 id="jd-heading" className="text-lg font-bold mb-3">3. Add a job description (optional)</h2>
      <JDInput value={draft.jobDescription} status={draft.uploadStatus}
        onJDChange={jobDescription => onChange({ jobDescription })}
        onStatusChange={uploadStatus => onChange({ uploadStatus })} />
    </section>
    <details className="surface-elevated rounded-xl p-5">
      <summary className="cursor-pointer font-semibold">Optional voice settings</summary>
      <label htmlFor="interviewer-voice" className="block mt-4 mb-2">Interviewer voice</label>
      <select id="interviewer-voice" className="btn-secondary" value={draft.selectedVoice}
        onChange={event => onChange({ selectedVoice: event.target.value })}>
        <option value="Kore">Kore (default)</option>
        <option value="Puck">Puck</option>
      </select>
    </details>
    <p style={{ color: 'var(--text-secondary)' }}>Next, check your microphone and review your choices before starting.</p>
    <button className="btn-primary" disabled={!draft.roleId} onClick={onContinue}>Check microphone</button>
    {!draft.roleId && <p className="text-sm">Choose a role to continue.</p>}
    <RecentPractice />
  </div>
);
