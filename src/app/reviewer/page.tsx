import Link from 'next/link';
import { ReviewerDashboard } from '@/components/ReviewerDashboard';

export default function ReviewerPage() {
  return (
    <div className="page-shell">
      <header className="top-nav">
        <div className="brand">Proctored Assessment Platform · Reviewer</div>
        <nav className="nav-links">
          <Link href="/">Candidate Onboarding</Link>
        </nav>
      </header>
      <ReviewerDashboard />
    </div>
  );
}
