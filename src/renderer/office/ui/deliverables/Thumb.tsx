import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { deliverableUrl } from '@shared/deliverables/ipc';
import type { DeliverableItem } from '@shared/deliverables/types';
import { Icon } from '../../../shared/theme/Icon';
import { readThumbnail } from './deliverableActions';
import { iconOf } from './kindIcons';

// Thumbnails the system made for a PDF or an Office file, kept while the window lives (null = it
// has none)
const made = new Map<string, string | null>();

function useNear(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          watcher.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [ref, near]);
  return near;
}

// how many PDF previews may be alive at once
const MAX_PDF_PREVIEWS = 8;
const livePreviews = new Set<string>();

function PdfPreview({ item }: { item: DeliverableItem }) {
  const [allowed] = useState(() => {
    if (livePreviews.size >= MAX_PDF_PREVIEWS) return false;
    livePreviews.add(item.id);
    return true;
  });
  useEffect(
    () => () => {
      livePreviews.delete(item.id);
    },
    [item.id],
  );
  if (!allowed) return <Fallback item={item} />;
  return (
    <>
      <iframe
        className="dv-thumb-pdf"
        src={`${deliverableUrl(item.id, item.name, item.updatedAt)}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
        title=""
        tabIndex={-1}
        aria-hidden="true"
        loading="lazy"
        referrerPolicy="no-referrer"
      />
      <span className="dv-thumb-ext dv-thumb-tag" aria-hidden="true">
        pdf
      </span>
    </>
  );
}

function SystemThumb({ item }: { item: DeliverableItem }) {
  const key = `${item.id}:${item.updatedAt}`;
  const [url, setUrl] = useState<string | null | undefined>(made.get(key));
  useEffect(() => {
    if (made.has(key)) return;
    let live = true;
    void readThumbnail(item.id)
      .then((value) => {
        made.set(key, value);
        if (live) setUrl(value);
      })
      .catch(() => {
        made.set(key, null);
        if (live) setUrl(null);
      });
    return () => {
      live = false;
    };
  }, [key, item.id]);
  if (url === undefined) return null; // still asking
  if (url === null)
    return item.viewer === 'pdf' ? <PdfPreview item={item} /> : <Fallback item={item} />;
  return <img className="dv-thumb-img" data-fit="top" src={url} alt="" draggable={false} />;
}

function Fallback({ item }: { item: DeliverableItem }) {
  return (
    <span className="dv-thumb-mark" aria-hidden="true">
      <Icon icon={iconOf(item)} size="lg" />
      <span className="dv-thumb-ext">{item.ext}</span>
    </span>
  );
}

function Picture({ item }: { item: DeliverableItem }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Fallback item={item} />;
  return (
    <img
      className="dv-thumb-img"
      src={deliverableUrl(item.id, item.name, item.updatedAt)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setBroken(true)}
    />
  );
}

export function Thumb({ item }: { item: DeliverableItem }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNear(ref);
  let body: React.ReactNode;
  if (item.missing) {
    body = <Fallback item={item} />;
  } else if (item.viewer === 'image') {
    body = near ? <Picture key={`${item.id}:${item.updatedAt}`} item={item} /> : null;
  } else if (item.viewer === 'video') {
    body = near ? (
      <>
        <video
          className="dv-thumb-img"
          src={`${deliverableUrl(item.id, item.name, item.updatedAt)}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          tabIndex={-1}
          aria-hidden="true"
        />
        <span className="dv-thumb-play" aria-hidden="true">
          <Icon icon={Play} />
        </span>
      </>
    ) : null;
  } else if (item.viewer === 'pdf' || item.viewer === 'external') {
    body = near ? <SystemThumb item={item} /> : null;
  } else if (item.excerpt !== '') {
    body = (
      <span className="dv-excerpt" data-kind={item.viewer}>
        {item.excerpt}
      </span>
    );
  } else {
    body = <Fallback item={item} />;
  }
  return (
    <span ref={ref} className="dv-thumb" data-kind={item.kind} data-viewer={item.viewer}>
      {body}
    </span>
  );
}
