import { Presence } from '../Presence';
import { WrappedModal } from './WrappedModal';
import { closeWrapped, useWrapped } from './wrappedState';

/** Renders the Crew Wrapped window while the shared "open" flag is set (mounted once in App.tsx) */
export function WrappedHost() {
  const { open, openCount } = useWrapped();
  return (
    <Presence show={open} panel>
      {open && <WrappedModal key={openCount} openCount={openCount} onClose={closeWrapped} />}
    </Presence>
  );
}
