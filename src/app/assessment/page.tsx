import { resolveSnapshotIntervalMs } from '@/core/config';
import { AssessmentWorkspace } from '@/components/AssessmentWorkspace';

export const dynamic = 'force-dynamic';

export default function AssessmentPage() {
  const snapshotIntervalMs = resolveSnapshotIntervalMs(
    process.env.TEST_SNAPSHOT_INTERVAL_MS ?? process.env.NEXT_PUBLIC_SNAPSHOT_INTERVAL_MS,
  );
  return <AssessmentWorkspace snapshotIntervalMs={snapshotIntervalMs} />;
}
