import Link from 'next/link';
import { OnboardingForm } from '@/components/OnboardingForm';

export default function HomePage() {
  return (
    <div className="page-shell">
      <header className="top-nav">
        <div className="brand">Proctored Assessment Platform</div>
        <nav className="nav-links">
          <Link href="/reviewer">Reviewer Dashboard</Link>
        </nav>
      </header>
      <main className="container-narrow">
        <OnboardingForm />
      </main>
    </div>
  );
}
