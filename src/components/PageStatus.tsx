import type { ReactNode } from 'react';
import { Ball } from './GameArt';

interface PageStatusProps {
  pending?: boolean;
  error?: string;
  children: ReactNode;
}

export function PageStatus({ pending, error, children }: PageStatusProps) {
  return (
    <>
      {pending && <div className="loading" role="status">
        <div className="loading-pitch" aria-hidden="true"><Ball/></div>
        در حال بارگیری…
      </div>}
      {error && <div className="error" role="alert" aria-live="assertive">{error}</div>}
      {!pending && children}
    </>
  );
}
