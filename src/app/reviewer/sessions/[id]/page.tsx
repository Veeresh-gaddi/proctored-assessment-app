import Link from 'next/link';
import { ReviewerSessionDetail } from '@/components/ReviewerSessionDetail';

export default async function ReviewerSessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="page-shell">
      <header className="top-nav">
        <div className="brand">Proctored Assessment Platform · Session Detail</div>
        <nav className="nav-links">
          <Link href="/reviewer">All Sessions</Link>
          <Link href="/">Onboarding</Link>
        </nav>
      </header>
      <ReviewerSessionDetail sessionId={id} />
    </div>
  );
}
