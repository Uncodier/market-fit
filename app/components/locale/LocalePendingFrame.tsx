'use client';

import { useContext, useLayoutEffect, type ReactNode } from 'react';
import { LocalePresentationReady } from '../../context/locale-presentation';
import { LOCALE_PENDING_ATTRIBUTE } from '../../context/locale-prepaint';
import './locale-pending.css';

/** Supply the shared shell fallback only inside the workspace layout branch. */
export function LocalePendingFrame({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const ready = useContext(LocalePresentationReady);

  // This boundary may hydrate later than its provider. Reveal only on its own
  // commit, not as soon as the outer provider has read the browser preference.
  useLayoutEffect(() => {
    if (ready) document.documentElement.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
  }, [ready]);

  return <>
    <div className="locale-pending-frame" hidden inert aria-hidden="true">
      {!ready && (fallback ?? <div className="locale-public-placeholder" />)}
    </div>
    <div className="locale-page-content">{children}</div>
  </>;
}