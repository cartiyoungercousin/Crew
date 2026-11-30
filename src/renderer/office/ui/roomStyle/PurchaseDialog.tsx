import { useSyncExternalStore } from 'react';
import { useBeans } from '../../../shared/beans/beansStore';
import { Modal } from '../Modal';
import { Presence } from '../Presence';
import { purchaseFlow } from './roomStyleFlow';
import { confirmCopy } from './roomStyleModel';

export function PurchaseDialog() {
  const state = useSyncExternalStore(purchaseFlow.subscribe, purchaseFlow.get);
  const beans = useBeans();
  const pending = state.pending;
  const copy = pending ? confirmCopy(pending, beans.ready ? beans.wallet.beans : 0) : null;
  return (
    <Presence show={pending !== null} exit="--dur-base" panel>
      {pending && copy && (
        <Modal
          title={copy.title}
          onClose={purchaseFlow.cancel}
          busy={state.busy}
          onSubmit={(e) => {
            e.preventDefault();
            void purchaseFlow.confirm();
          }}
          footer={
            <>
              <button
                type="button"
                className="secondary"
                onClick={purchaseFlow.cancel}
                disabled={state.busy}
              >
                Cancel
              </button>
              <button type="submit" disabled={state.busy}>
                {copy.confirm}
              </button>
            </>
          }
        >
          {/* one block, so the sentences read as one message (the dialog's own gap is the one between form groups) */}
          <div className="rs-confirm">
            {copy.lines.map((line, i) => (
              <p key={i} className="rs-confirm-line">
                {line}
              </p>
            ))}
            {state.error && (
              <p className="rs-note" role="alert">
                {state.error}
              </p>
            )}
          </div>
        </Modal>
      )}
    </Presence>
  );
}
