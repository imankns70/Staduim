import type { ReactNode } from 'react';

interface PageStatusProps {
  pending?: boolean;
  error?: string;
  children: ReactNode;
}

export function PageStatus({ pending, error, children }: PageStatusProps) {
  return (
    <>
      {pending && <div className="loading" role="status" aria-live="polite">در حال بارگیری…</div>}
      {error && <div className="error" role="alert" aria-live="assertive">{error}</div>}
      {!pending && children}
    </>
  );
}
