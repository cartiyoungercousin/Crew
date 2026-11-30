import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type RefObject,
} from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Heart,
  ImageOff,
  Trash2,
  X,
} from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { Select } from '../../office/ui/Select';
import { tip } from '../../shared/theme/TooltipHost';
import type { HouseController } from '../HouseController';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import {
  FILTER_NAMES,
  MAX_CAPTION,
  MAX_PHOTOS,
  exportFileName,
  photoCaption,
  type PhotoMeta,
} from './albumModel';
import { photoPng } from './develop';
import { photoAlbum, type AlbumView, type FrameInfo, type PhotoAlbum } from './PhotoAlbum';
import { savePhotoToDisk } from './photoActions';
import './photoAlbum.css';

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

function useAlbumKeys(
  album: PhotoAlbum,
  controller: HouseController,
  modalRef: RefObject<boolean>,
): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || modalRef.current) return;
      const v = album.getState();
      const k = e.key.toLowerCase();
      if (!v.open) {
        if (k !== 'g' || e.repeat) return;
        if (!controller.getState().ready || controller.player?.isBuilding) return;
        if (album.open()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      // open: nothing behind it hears the keys
      e.stopImmediatePropagation();
      if (k === 'escape') {
        e.preventDefault();
        if (v.selected) album.select(null);
        else album.close();
      } else if (k === 'g' && !e.repeat) {
        e.preventDefault();
        album.close();
      } else if (v.selected && (k === 'arrowright' || k === 'arrowleft')) {
        e.preventDefault();
        album.step(k === 'arrowright' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [album, controller, modalRef]);
}

export function PhotoAlbumPanel({
  controller,
}: {
  controller: HouseController;
}): ReactElement | null {
  const album = photoAlbum();
  const v = useSyncExternalStore(album.subscribe, album.getState);
  const modalRef = useRef(false);
  useAlbumKeys(album, controller, modalRef);
  if (!v.open) return null;
  return <Album album={album} v={v} modalRef={modalRef} />;
}

function Album({
  album,
  v,
  modalRef,
}: {
  album: PhotoAlbum;
  v: AlbumView;
  modalRef: RefObject<boolean>;
}): ReactElement {
  const [favOnly, setFavOnly] = useState(false);
  const selected = v.selected ? (v.photos.find((p) => p.id === v.selected) ?? null) : null;
  const list = favOnly ? v.photos.filter((p) => p.fav) : v.photos;
  const frames = album.frameList();
  return (
    <div
      className="pa-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && album.close()}
    >
      <section className="pa" role="dialog" aria-modal="true" aria-label="Photo album">
        <header className="pa-head">
          {selected ? (
            <button
              type="button"
              className="ghost compact pa-back"
              onClick={() => album.select(null)}
              {...tip('All photos', { side: 'bottom', kbd: 'Esc' })}
            >
              <Icon icon={ArrowLeft} size={16} /> All photos
            </button>
          ) : (
            <h2>Photo album</h2>
          )}
          <span className="pa-count">
            {v.photos.length} of {MAX_PHOTOS}
          </span>
          <button
            type="button"
            className="ghost icon-button compact pa-close"
            aria-label="Close the album"
            onClick={() => album.close()}
            {...tip('Close', { side: 'bottom', kbd: 'G' })}
          >
            <Icon icon={X} size={16} />
          </button>
        </header>
        {!v.durable && v.ready && (
          <p className="pa-warn" role="status">
            Some photos last only until you close Crew: there is no room to keep them on this
            computer.
          </p>
        )}
        {selected ? (
          <Viewer
            key={selected.id}
            album={album}
            photo={selected}
            frames={frames}
            v={v}
            modalRef={modalRef}
          />
        ) : (
          <>
            {v.photos.length > 0 && (
              <div className="pa-tabs" role="radiogroup" aria-label="Show">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!favOnly}
                  className="pa-tab"
                  data-on={!favOnly}
                  onClick={() => setFavOnly(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={favOnly}
                  className="pa-tab"
                  data-on={favOnly}
                  onClick={() => setFavOnly(true)}
                >
                  <Icon icon={Heart} size={14} /> Favourites
                </button>
              </div>
            )}
            <Grid album={album} list={list} v={v} empty={favOnly ? 'favs' : 'none'} />
            <Frames album={album} frames={frames} v={v} />
          </>
        )}
        {v.note && (
          <p className="pa-note" role="status">
            {v.note}
          </p>
        )}
      </section>
    </div>
  );
}

function Grid({
  album,
  list,
  v,
  empty,
}: {
  album: PhotoAlbum;
  list: readonly PhotoMeta[];
  v: AlbumView;
  empty: 'none' | 'favs';
}): ReactElement {
  if (!v.ready) return <p className="pa-empty">Opening your album…</p>;
  if (list.length === 0)
    return (
      <p className="pa-empty">
        {empty === 'favs'
          ? 'No favourites yet. Open a photo and press the heart.'
          : 'No photos yet. Press 1 for the camera, then click to take one.'}
      </p>
    );
  return (
    <ul className="pa-grid" aria-label="Your photos">
      {list.map((p) => {
        const framed = v.shown.includes(p.id);
        return (
          <li key={p.id}>
            <button
              type="button"
              className="pa-thumb"
              aria-label={`${p.caption || p.place || 'Photo'}, ${photoCaption(p)}`}
              onClick={() => album.select(p.id)}
            >
              <img src={p.thumb} alt="" loading="lazy" />
              <span className="pa-thumb-when">{p.caption || photoCaption(p)}</span>
              {(p.fav || framed) && (
                <span className="pa-badges" aria-hidden="true">
                  {p.fav && <Icon icon={Heart} size={12} />}
                  {framed && <Icon icon={ImageIcon} size={12} />}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Frames({
  album,
  frames,
  v,
}: {
  album: PhotoAlbum;
  frames: readonly FrameInfo[];
  v: AlbumView;
}): ReactElement | null {
  if (frames.length === 0) return null;
  return (
    <div className="pa-frames">
      <h3>Picture frames</h3>
      <ul>
        {frames.map((f) => {
          const id = v.shown[f.slot] ?? null;
          const photo = id ? v.photos.find((p) => p.id === id) : undefined;
          const choice = v.frames[f.slot] ?? 'auto';
          return (
            <li key={f.slot} className="pa-frame">
              <span className="pa-frame-pic">
                {photo ? <img src={photo.thumb} alt="" /> : <Icon icon={ImageOff} size={18} />}
              </span>
              <span className="pa-frame-text">
                <b>{f.room}</b>
                <span>
                  {choice === 'paint'
                    ? 'Its painting'
                    : choice === 'auto'
                      ? photo
                        ? 'Your newest photos'
                        : 'Its painting (no photo yet)'
                      : 'A photo you hung'}
                </span>
              </span>
              <Select
                className="pa-frame-pick"
                aria-label={`What the frame in the ${f.room.toLowerCase()} shows`}
                value={choice === 'auto' || choice === 'paint' ? choice : 'pinned'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'auto' || val === 'paint') album.setFrame(f.slot, val);
                }}
              >
                <option value="auto">Newest photos</option>
                <option value="paint">Painting</option>
                {choice !== 'auto' && choice !== 'paint' && (
                  <option value="pinned" disabled>
                    A photo you hung
                  </option>
                )}
              </Select>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Viewer({
  album,
  photo,
  frames,
  v,
  modalRef,
}: {
  album: PhotoAlbum;
  photo: PhotoMeta;
  frames: readonly FrameInfo[];
  v: AlbumView;
  modalRef: RefObject<boolean>;
}): ReactElement {
  const [full, setFull] = useState<{ id: string; url: string } | null>(null);
  const [caption, setCaption] = useState(photo.caption);
  const [border, setBorder] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let live = true;
    void album.fullUrl(photo.id).then((url) => {
      if (live && url) setFull({ id: photo.id, url });
    });
    return () => {
      live = false;
    };
  }, [album, photo.id]);
  useEffect(() => {
    modalRef.current = confirm;
  }, [confirm, modalRef]);
  const src = full?.id === photo.id ? full.url : photo.thumb;
  const shownIn = v.shown.indexOf(photo.id);
  const frameRoom = shownIn >= 0 ? frames.find((f) => f.slot === shownIn)?.room : undefined;
  const commitCaption = (): void => {
    if (caption !== photo.caption) void album.caption(photo.id, caption);
  };
  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const url = await album.fullUrl(photo.id);
      const png = url ? await photoPng(url, photo, border) : null;
      if (!png) {
        album.say('That photo could not be drawn for saving.');
        return;
      }
      const r = await savePhotoToDisk(png, exportFileName(photo));
      if (r.ok) album.say(`Saved to ${r.path}`);
      else if (r.code !== 'cancelled')
        album.say('It could not be saved there. Try another folder.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pa-view">
      <figure className="pa-big">
        <img src={src} alt={photo.caption || `Photo in the ${photo.place || 'house'}`} />
        {v.photos.length > 1 && (
          <>
            <button
              type="button"
              className="icon-button pa-step"
              data-dir="prev"
              aria-label="Previous photo"
              onClick={() => album.step(-1)}
              {...tip('Previous', { side: 'right', kbd: '←' })}
            >
              <Icon icon={ChevronLeft} size={18} />
            </button>
            <button
              type="button"
              className="icon-button pa-step"
              data-dir="next"
              aria-label="Next photo"
              onClick={() => album.step(1)}
              {...tip('Next', { side: 'left', kbd: '→' })}
            >
              <Icon icon={ChevronRight} size={18} />
            </button>
          </>
        )}
      </figure>
      <div className="pa-side">
        <input
          className="pa-caption"
          type="text"
          value={caption}
          maxLength={MAX_CAPTION}
          placeholder="Add a caption"
          aria-label="Caption"
          onChange={(e) => setCaption(e.target.value)}
          onBlur={commitCaption}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setCaption(photo.caption);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        <p className="pa-meta">
          {photoCaption(photo)}
          {photo.filter !== 'none' && ` · ${FILTER_NAMES[photo.filter]}`}
        </p>
        <p className="pa-meta">
          {frameRoom ? `On the wall in the ${frameRoom.toLowerCase()}.` : 'Not on a wall.'}
        </p>
        <div className="pa-actions">
          <button
            type="button"
            className="secondary compact pa-fav"
            data-on={photo.fav}
            aria-pressed={photo.fav}
            onClick={() => void album.favourite(photo.id, !photo.fav)}
          >
            <Icon icon={Heart} size={15} /> {photo.fav ? 'Favourite' : 'Make favourite'}
          </button>
          <button
            type="button"
            className="secondary compact"
            disabled={frames.length === 0}
            onClick={() => album.hangNearest(photo.id)}
          >
            <Icon icon={ImageIcon} size={15} /> Hang in the nearest frame
          </button>
          {frames.length > 0 && (
            <Select
              className="pa-hang"
              aria-label="Hang it in a frame"
              value=""
              onChange={(e) => {
                const slot = Number(e.target.value);
                if (Number.isInteger(slot) && e.target.value !== '') album.hang(photo.id, slot);
              }}
            >
              <option value="">Hang in…</option>
              {frames.map((f) => (
                <option key={f.slot} value={f.slot}>
                  {`Frame ${f.slot + 1} · ${f.room}`}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="pa-actions">
          <button
            type="button"
            className="secondary compact"
            disabled={busy}
            onClick={() => void save()}
          >
            <Icon icon={Download} size={15} /> {busy ? 'Saving…' : 'Save to disk'}
          </button>
          <label className="pa-border">
            <input type="checkbox" checked={border} onChange={(e) => setBorder(e.target.checked)} />
            With a polaroid border
          </label>
        </div>
        <div className="pa-actions">
          <button
            type="button"
            className="ghost compact pa-delete"
            onClick={() => setConfirm(true)}
          >
            <Icon icon={Trash2} size={15} /> Delete
          </button>
        </div>
      </div>
      {confirm && (
        <ConfirmDialog
          title="Delete this photo?"
          lines={[
            'It is removed from this computer and taken off the wall. This cannot be undone.',
          ]}
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void album.remove(photo.id);
          }}
        />
      )}
    </div>
  );
}
