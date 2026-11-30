import { useState } from 'react';
import { ExternalLink, FolderOpen, Music, ShieldCheck } from 'lucide-react';
import type { DeliverableItem } from '@shared/deliverables/types';
import { Icon } from '../../../shared/theme/Icon';
import { Thumb } from './Thumb';

interface Actions {
  onOpen: () => void;
  onReveal: () => void;
}

export function VideoView({ url, onOpen }: { url: string } & Pick<Actions, 'onOpen'>) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="dv-notice">
        <p className="dv-notice-title">This video cannot be played here</p>
        <p className="dv-notice-body">Its format may not be one the window can decode.</p>
        <button type="button" className="secondary" onClick={onOpen}>
          <Icon icon={ExternalLink} />
          Open with default app
        </button>
      </div>
    );
  }
  return (
    <div className="dv-media">
      <video
        className="dv-video"
        src={url}
        controls
        preload="metadata"
        playsInline
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function AudioView({
  url,
  item,
  onOpen,
}: { url: string; item: DeliverableItem } & Pick<Actions, 'onOpen'>) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="dv-media dv-audio">
      <span className="dv-audio-mark" aria-hidden="true">
        <Icon icon={Music} size="lg" />
      </span>
      <p className="dv-audio-title">{item.name}</p>
      {failed ? (
        <button type="button" className="secondary" onClick={onOpen}>
          <Icon icon={ExternalLink} />
          Open with default app
        </button>
      ) : (
        <audio
          className="dv-audio-el"
          src={url}
          controls
          preload="metadata"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export function PdfView({ url, title }: { url: string; title: string }) {
  return (
    <div className="dv-frame-wrap">
      <iframe
        className="dv-frame"
        src={`${url}#view=FitH&navpanes=0`}
        title={title}
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

export function HtmlView({ url, title }: { url: string; title: string }) {
  return (
    <div className="dv-frame-wrap">
      <p className="dv-frame-note">
        <Icon icon={ShieldCheck} />
        Shown without scripts or network access
      </p>
      <iframe
        className="dv-frame dv-frame-html"
        src={url}
        title={title}
        sandbox=""
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

export function ExternalView({ item, onOpen, onReveal }: { item: DeliverableItem } & Actions) {
  return (
    <div className="dv-notice dv-external">
      <div className="dv-external-thumb">
        <Thumb item={item} />
      </div>
      <p className="dv-notice-title">{item.name}</p>
      <p className="dv-notice-body">This kind of file opens in its own app.</p>
      <div className="dv-notice-actions">
        <button type="button" onClick={onOpen}>
          <Icon icon={ExternalLink} />
          Open with default app
        </button>
        <button type="button" className="secondary" onClick={onReveal}>
          <Icon icon={FolderOpen} />
          Show in folder
        </button>
      </div>
    </div>
  );
}
