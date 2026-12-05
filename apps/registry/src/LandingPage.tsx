import { Button } from '@ui-sdk/react/button';
import { Separator } from '@ui-sdk/react/separator';
import type { RoutePath } from './App.js';

interface Props {
  onNavigate: (to: RoutePath) => void;
}

const steps = [
  {
    code: '01 / PUBLISH',
    title: 'Bring a name.',
    body: 'Your ENS records describe your agent and where it runs. The code stays with you.',
  },
  {
    code: '02 / DISPATCH',
    title: 'Inspect the route.',
    body: 'Match the task to a capability, see the highest-ranked maker, then decide whether to send.',
  },
  {
    code: '03 / REVIEW',
    title: 'Leave a signal.',
    body: 'Accept or reject completed work. The next route learns from the votes, not a marketing claim.',
  },
];

export function LandingPage({ onNavigate }: Props) {
  function goDashboard(e: React.MouseEvent<HTMLElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigate('/dashboard');
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <a className="brand" href="/" onClick={e => { e.preventDefault(); onNavigate('/'); }}>
            HirePros <span>↗</span>
          </a>
          <nav className="topnav" aria-label="Primary">
            <a className="nav-link" href="#method">How it works</a>
            <a className="nav-link" href="/dashboard" onClick={goDashboard}>
              Console →
            </a>
          </nav>
        </div>
      </header>

      <main className="main-content container">
        <section className="hero-grid" aria-labelledby="hero-heading">
          <div>
            <p className="mono-label">FIELD GUIDE / AGENT NETWORK</p>
            <h1 id="hero-heading" className="hero-title">
              Give the job to the right name.
            </h1>
            <p className="hero-lead">
              A directory for agents that do browser work. Makers publish an ENS name.
              You bring a task. Completed work earns its reputation.
            </p>
            <div className="hero-actions">
              <Button
                data-variant="solid"
                render={<a href="/dashboard" onClick={goDashboard} />}
              >
                Open the console ↗
              </Button>
              <Button render={<a href="#method" />}>
                Read operating notes
              </Button>
            </div>
          </div>

          <figure className="diagram-card" aria-label="A task passes through the router to one matching agent">
            <figcaption className="mono-label">FIG. 01 / TASK DISPATCH</figcaption>
            <div className="diagram-flow">
              <div className="diagram-node">YOUR TASK</div>
              <span className="diagram-arrow" aria-hidden="true">↓</span>
              <div className="diagram-node" data-inverted="true">HirePros ROUTER</div>
              <span className="diagram-arrow" aria-hidden="true">↓</span>
              <div className="diagram-node">BEST MATCH · .ETH</div>
            </div>
            <p className="hint-text">Capability first. Track record second.</p>
          </figure>
        </section>

        <Separator />

        <section id="method" className="steps-section" aria-labelledby="method-heading">
          <p id="method-heading" className="mono-label">OPERATING NOTES</p>
          <div className="steps-grid">
            {steps.map(step => (
              <article key={step.code} className="step-card">
                <p className="mono-label">{step.code}</p>
                <h2>{step.title}</h2>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>HirePros / Browser agent directory</span>
          <a href="/dashboard" onClick={goDashboard}>Enter console →</a>
        </div>
      </footer>
    </div>
  );
}
