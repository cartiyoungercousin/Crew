import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deskShowing, type HideMode } from '@shared/overlay';
import { pickDeskBuddies } from '@shared/agent';
import { needsAttention } from '@shared/monitor';
import type { DeskPanelEdge } from '@shared/settings';
import { agentStore } from '../shared/agentStore';
import { settingsStore } from '../shared/settingsStore';
import { useAgents } from '../shared/useAgents';
import { EMPTY_CALLS } from '@shared/calls';
import { useAppState } from '../shared/useAppState';
import { IncomingCallCard } from '../office/ui/calls/IncomingCallCard';
import { useSetting } from '../shared/useSettings';
import { useFocusMode } from '../shared/useFocusMode';
import { timelineStore } from '../shared/timelineStore';
import { beansStore } from '../shared/beans/beansStore';
import { BuddyMenu } from './BuddyMenu';
import { ChatBubble } from './ChatBubble';
import { BubbleDismiss, PointerGesture, engagesBubble } from './gesture';
import { ContextLossPolicy } from './contextLoss';
import { DeskStage } from './DeskStage';
import { PillStrip } from './PillStrip';
import { QuickReplyToasts } from './QuickReplyToasts';
import { placeBubble, type BubblePlacement } from './scene/bubbleLayout';
import { captionDuration, homeDisplay, type OverlayScene } from './scene/OverlayScene';
import { interactiveKey } from './buddyInteractive';
import { captureState, useClickThrough } from './useClickThrough';
import { placeCard, type CardPlacement } from './monitor/cardPlacement';
import { Drawer, type TabId } from './monitor/Drawer';
import { HoverCard } from './monitor/HoverCard';
import { HoverIntent } from './monitor/hoverIntent';
import { MoreBuddies } from './monitor/MoreBuddies';
import { NeedsStrip } from './monitor/NeedsStrip';
import type { FloorZoneReport } from './monitor/floorZone';
import type { FloorRange } from './scene/hangout';

declare global {
  interface Window {
    __crewOverlay?: {
      stats: () => ReturnType<OverlayScene['stats']> | null;
      rendering: '3d' | '2d';
      simulateCursor: (x: number | null, y?: number, idle?: number | null) => void;
      addBuddies: (count: number) => string[];
      play: (agentId: string, behavior: string) => boolean;
      // Pretend an agent is in a visual state (drawing only).
      setVisual: (agentId: string, visual: string, label?: string) => void;
      freeze: (on: boolean) => void;
      hitTest: (x: number, y: number) => string | null;
      dragging: () => boolean;
      sim: OverlayScene['sim'] | null;
      circleOf: (agentId: string) => { x: number; y: number; r: number } | null;
      animalRef: (agentId: string, ref: string | null) => boolean;
      feet: (agentId: string) => { name: string; x: number; y: number }[];
      react: (agentId: string, kind: string) => string;
      frameCosts: () => number[];
      reactions: () => { agentId: string; kind: string; at: number }[];
    };
  }
}

export function Overlay() {
  const agents = useAgents();
  const appState = useAppState();
  const calls = appState?.calls ?? EMPTY_CALLS;
  const watchedIds = appState?.doneWatch ?? [];
  const [quality] = useSetting('graphics.quality');
  const [reducedSetting] = useSetting('ui.reducedMotion');
  const [quietOn] = useSetting('desk.quietHours');
  const [quietStart] = useSetting('desk.quietStart');
  const [quietEnd] = useSetting('desk.quietEnd');
  const [webglFailed, setWebglFailed] = useState(false);
  // A lost graphics context shows the flat pills for a moment, then the stage is built again (see
  // contextLoss.ts).
  const lossPolicy = useRef(new ContextLossPolicy());
  const rebuildTimer = useRef<number | null>(null);
  const onStageFail = useCallback((reason: string) => {
    console.warn('[crew] desk mode falls back to 2D:', reason);
    setWebglFailed(true);
    const wait = lossPolicy.current.lost(Date.now());
    if (rebuildTimer.current !== null) window.clearTimeout(rebuildTimer.current);
    rebuildTimer.current =
      wait === null
        ? null
        : window.setTimeout(() => {
            rebuildTimer.current = null;
            setWebglFailed(false);
          }, wait);
  }, []);
  useEffect(
    () => () => {
      if (rebuildTimer.current !== null) window.clearTimeout(rebuildTimer.current);
    },
    [],
  );
  const [scene, setScene] = useState<OverlayScene | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  const [placement, setPlacement] = useState<BubblePlacement | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [panelEdge, setPanelEdge] = useSetting('desk.panelEdge');
  const pinned = panelEdge !== 'off';
  // desk mode is one screen for every room
  const deskBuddies = useMemo(() => pickDeskBuddies(agents, needsAttention), [agents]);
  const focusMode = useFocusMode();
  // The monitor: the hover card over a buddy, the drawer (or the pinned side panel) and the "Needs
  // you" strip
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef(false);
  const [tab, setTab] = useState<TabId>('now');
  const [monitorAgent, setMonitorAgent] = useState<string | null>(null);
  const intent = useRef(new HoverIntent());
  const [cardId, setCardId] = useState<string | null>(null);
  const [cardPlacement, setCardPlacement] = useState<CardPlacement | null>(null);
  const [hoverActive, setHoverActive] = useState(false);
  const focusedRef = useRef(false);
  const hoveredRef = useRef<string | null>(null);
  const panelEdgeRef = useRef<DeskPanelEdge>('off');
  useEffect(() => {
    panelEdgeRef.current = panelEdge;
  }, [panelEdge]);
  const use3d = quality !== 'off' && !webglFailed;
  const visible = deskShowing(appState);

  const display = useMemo(() => {
    const q = new URLSearchParams(window.location.search);
    return {
      index: Math.max(0, Number(q.get('d')) || 0),
      count: Math.max(1, Number(q.get('n')) || 1),
      spread: q.get('s') === '1',
    };
  }, []);

  const sceneHit = useCallback((x: number, y: number) => scene?.hitTest(x, y) != null, [scene]);
  const holdDrag = useCallback(() => scene?.dragging === true, [scene]);
  // Each close makes the window click-through again at once (until the next mouse move says
  // otherwise)
  const [closes, setCloses] = useState(0);
  useClickThrough({
    ...(use3d ? { sceneHit, hold: holdDrag } : {}),
    releaseSignal: closes,
  });

  // ---- the chat bubble
  const syncFocus = useCallback(async () => {
    const want = openRef.current !== null || drawerRef.current;
    if (want === focusedRef.current) return;
    focusedRef.current = want;
    await window.crew.setOverlayFocus(want);
  }, []);
  const closeDrawer = useCallback(async () => {
    if (!drawerRef.current) return;
    drawerRef.current = false;
    setDrawerOpen(false);
    setCloses((n) => n + 1);
    await syncFocus();
  }, [syncFocus]);
  const open = useCallback(
    async (id: string | null) => {
      if (id === openRef.current) return;
      openRef.current = id;
      if (id === null) {
        setOpenId(null);
        setPlacement(null);
        setCloses((n) => n + 1);
        await syncFocus();
        return;
      }
      // A chat bubble and the drawer never share the screen.
      if (drawerRef.current) {
        drawerRef.current = false;
        setDrawerOpen(false);
      }
      await syncFocus();
      if (openRef.current === id) setOpenId(id);
    },
    [syncFocus],
  );
  const openDrawer = useCallback(
    async (nextTab: TabId, agentId: string | null) => {
      setTab(nextTab);
      setMonitorAgent(agentId);
      setCardId(null);
      intent.current.dismiss();
      if (panelEdgeRef.current !== 'off') return;
      if (openRef.current !== null) {
        openRef.current = null;
        setOpenId(null);
        setPlacement(null);
      }
      drawerRef.current = true;
      setDrawerOpen(true);
      await syncFocus();
    },
    [syncFocus],
  );
  const toggle = useCallback((id: string) => void open(openRef.current === id ? null : id), [open]);
  // Where an agent's buddy is in this window (the reply toast from the quick-chat bar points at
  // it), or null.
  const anchorOf = useCallback(
    (id: string) => {
      if (use3d) {
        const a = scene?.anchor(id);
        return a ? { x: a.x, top: Math.min(a.top, a.y - 24), bottom: a.bottom } : null;
      }
      const pill = document.querySelector(`[data-pill="${CSS.escape(id)}"]`);
      if (!pill) return null;
      const r = pill.getBoundingClientRect();
      return { x: r.left + r.width / 2, top: r.top, bottom: r.bottom };
    },
    [scene, use3d],
  );
  // The panels along the bottom edge ("Needs you", "+N") say which stretch of the floor they cover
  const floorZones = useRef(new Map<string, FloorRange>());
  const reportFloorZone = useCallback<FloorZoneReport>(
    (key, range) => {
      if (range) floorZones.current.set(key, range);
      else floorZones.current.delete(key);
      scene?.setKeepClear([...floorZones.current.values()]);
    },
    [scene],
  );
  // A reply whose buddy is on no screen shows on the first one
  const fallbackToast = useCallback(
    (id: string) => {
      const at = use3d ? deskBuddies.shown.findIndex((a) => a.config.id === id) : -1;
      return at < 0
        ? display.index === 0
        : homeDisplay(at, display.count, display.spread) === display.index;
    },
    [use3d, deskBuddies, display],
  );
  const close = useCallback(() => void open(null), [open]);
  const closeMenu = useCallback(() => {
    setMenu(null);
    setCloses((n) => n + 1);
  }, []);

  // ---- the user and the buddies
  useEffect(() => {
    if (!use3d || !scene) return;
    const gesture = new PointerGesture();
    const sample = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY, t: performance.now() });
    const onMove = (e: PointerEvent) => {
      const hovered =
        captureState.interactive || e.buttons === 0 ? scene.hitTest(e.clientX, e.clientY) : null;
      hoveredRef.current = hovered;
      scene.setHovered(hovered);
      // The hover card: a pointer resting on a buddy for a moment (never while dragging or holding
      // a button).
      intent.current.pointerOver(
        scene.dragging || e.buttons !== 0 ? null : hovered,
        performance.now(),
      );
      setHoverActive(intent.current.active);
      const r = gesture.move(e.buttons, e.clientX, e.clientY);
      if (r && 'startDrag' in r) {
        intent.current.dismiss();
        setCardId(null);
        if (openRef.current === r.startDrag) close();
        scene.beginDrag(r.startDrag, e.clientX, e.clientY);
      } else if (r && 'drag' in r) scene.dragTo(e.clientX, e.clientY);
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (target?.closest('[data-hit]')) {
        gesture.cancel();
        return;
      }
      // The window only captures the mouse while it is over a buddy, the bubble or the menu
      const id = captureState.interactive ? scene.hitTest(e.clientX, e.clientY) : null;
      if (id === null && openRef.current !== null) close();
      gesture.press(id, e.buttons, sample(e));
    };
    const onUp = (e: PointerEvent) => {
      const out = gesture.release(scene.hitTest(e.clientX, e.clientY), sample(e));
      if (out.kind === 'drop') {
        scene.endDrag();
        setCloses((n) => n + 1);
      } else if (out.kind === 'click') {
        intent.current.dismiss();
        setCardId(null);
        scene.poke(out.id);
        toggle(out.id);
      }
    };
    const onCancel = () => {
      if (gesture.cancel().kind === 'drop') scene.endDrag();
    };
    const onContext = (e: MouseEvent) => {
      const id = captureState.interactive ? scene.hitTest(e.clientX, e.clientY) : null;
      if (id === null) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, id });
    };
    // The overlay covers the work area only
    const onLeave = () => {
      hoveredRef.current = null;
      scene.setHovered(null);
      intent.current.pointerOver(null, performance.now());
      setHoverActive(intent.current.active);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('contextmenu', onContext);
    document.documentElement.addEventListener('mouseleave', onLeave);
    window.addEventListener('blur', onCancel);
    return () => {
      document.documentElement.removeEventListener('mouseleave', onLeave);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('contextmenu', onContext);
      window.removeEventListener('blur', onCancel);
    };
  }, [scene, use3d, toggle, close]);

  useEffect(() => {
    if (openId === null) return;
    const dismiss = new BubbleDismiss();
    dismiss.open(performance.now());
    let armed = document.hasFocus(); // blur only counts once the window really had focus
    const insideBubble = (x: number, y: number) => {
      const r = document.querySelector('.chat-bubble')?.getBoundingClientRect();
      return !!r && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8;
    };
    const onMove = (e: MouseEvent) =>
      dismiss.pointer(performance.now(), insideBubble(e.clientX, e.clientY));
    const onEngage = (e: Event) => {
      if (engagesBubble(e.target as Element | null)) dismiss.engage();
    };
    const onFocus = () => {
      armed = true;
    };
    const onBlur = () => {
      if (armed) close();
    };
    const timer = window.setInterval(() => {
      if (dismiss.shouldClose(performance.now())) close();
    }, 250);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('input', onEngage, true);
    document.addEventListener('pointerdown', onEngage, true);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('input', onEngage, true);
      document.removeEventListener('pointerdown', onEngage, true);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [openId, close]);

  // Escape closes the bubble
  useEffect(() => {
    if (openId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openId, close]);

  // The agent the bubble belongs to was removed.
  const openAgent = openId ? (agents.find((a) => a.config.id === openId) ?? null) : null;
  useEffect(
    () =>
      agentStore.subscribeRemovals((removed) => {
        if (openRef.current === removed) close();
      }),
    [close],
  );

  // Keep the bubble over its buddy (the buddy holds still while the bubble is open).
  useEffect(() => {
    if (openId === null) return;
    const update = () => {
      const win = { width: window.innerWidth, height: window.innerHeight };
      let anchor: { x: number; top: number; bottom: number } | null = null;
      if (use3d) {
        const a = scene?.anchor(openId);
        if (a) anchor = { x: a.x, top: Math.min(a.top, a.y - 24), bottom: a.bottom };
      } else {
        const pill = document.querySelector(`[data-pill="${CSS.escape(openId)}"]`);
        if (pill) {
          const r = pill.getBoundingClientRect();
          anchor = { x: r.left + r.width / 2, top: r.top, bottom: r.bottom };
        }
      }
      if (!anchor) return;
      const next = placeBubble(anchor, win);
      setPlacement((cur) =>
        cur &&
        Math.abs(cur.left - next.left) < 0.5 &&
        Math.abs(cur.top - next.top) < 0.5 &&
        cur.height === next.height &&
        cur.side === next.side &&
        Math.abs(cur.tailX - next.tailX) < 0.5
          ? cur
          : next,
      );
    };
    update();
    const timer = window.setInterval(update, 100);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', update);
    };
  }, [openId, scene, use3d]);

  useEffect(() => {
    intent.current.suppress(openId !== null || drawerOpen || menu !== null);
  }, [openId, drawerOpen, menu]);
  // Poll only while there is something to decide (a buddy to open on, or a card to close).
  useEffect(() => {
    if (!hoverActive) return;
    const timer = window.setInterval(() => {
      const id = intent.current.tick(performance.now());
      setCardId((cur) => (cur === id ? cur : id));
      setHoverActive(intent.current.active);
    }, 80);
    return () => window.clearInterval(timer);
  }, [hoverActive]);
  // Keep the card over its buddy (it grows upward from the head)
  useEffect(() => {
    if (cardId === null) return;
    const update = () => {
      const a = use3d ? scene?.anchor(cardId) : null;
      if (!a) return;
      const next = placeCard(
        { x: a.x, top: Math.min(a.top, a.y - 24), bottom: a.bottom },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setCardPlacement((cur) =>
        cur &&
        cur.left === next.left &&
        cur.edge === next.edge &&
        cur.side === next.side &&
        cur.maxHeight === next.maxHeight &&
        cur.tailX === next.tailX
          ? cur
          : next,
      );
    };
    update();
    const timer = window.setInterval(update, 100);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', update);
    };
  }, [cardId, scene, use3d]);
  // A card goes away with its buddy, and when the window loses the pointer's attention.
  useEffect(
    () =>
      agentStore.subscribeRemovals((removed) => {
        setCardId((cur) => (cur === removed ? null : cur));
      }),
    [],
  );

  useEffect(() => {
    if (!drawerOpen) return;
    let armed = document.hasFocus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void closeDrawer();
    };
    const onFocus = () => {
      armed = true;
    };
    const onBlur = () => {
      if (armed) void closeDrawer();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [drawerOpen, closeDrawer]);
  // Pinning turns the floating drawer into the side panel.
  useEffect(() => {
    if (pinned && drawerRef.current) void closeDrawer();
  }, [pinned, closeDrawer]);
  // The timeline reads events as they come, so it starts with the window, not when the drawer first
  // opens.
  useEffect(() => timelineStore.start(), []);

  useEffect(() => {
    if (!scene) return;
    scene.setFocus(
      focusMode ? new Set(agents.filter((a) => needsAttention(a)).map((a) => a.config.id)) : null,
    );
  }, [scene, focusMode, agents]);

  useEffect(() => scene?.setHidden(!visible), [scene, visible]);
  useEffect(() => scene?.setSelected(openId), [scene, openId]);
  // A call is ringing: the buddy shows a phone glyph (the card below answers it)
  useEffect(
    () => scene?.setRinging(calls.ringing?.agentId ?? null),
    [scene, calls.ringing?.agentId],
  );
  useEffect(() => {
    scene?.setQuiet({ enabled: quietOn, start: quietStart, end: quietEnd });
  }, [scene, quietOn, quietStart, quietEnd]);
  useEffect(() => {
    const prefers = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () =>
      scene?.setReducedMotion(
        reducedSetting === 'on' || (reducedSetting === 'system' && prefers.matches),
      );
    apply();
    prefers.addEventListener('change', apply);
    return () => prefers.removeEventListener('change', apply);
  }, [scene, reducedSetting]);

  // The cursor feed (main sends it, at 15 Hz, only while the overlay is visible)
  useEffect(() => {
    if (!scene) return;
    const offCursor = window.crew.onOverlayCursor((cursor) =>
      scene.setCursor(cursor ? { x: cursor.x, y: cursor.y } : null, cursor?.idle ?? null),
    );
    const offForeground = window.crew.onOverlayForeground((rect) => scene.setForeground(rect));
    return () => {
      offCursor();
      offForeground();
    };
  }, [scene]);

  // narration captions: the office window speaks, here the same line is shown over the buddy
  useEffect(() => {
    if (!scene) return;
    settingsStore.start();
    return window.crew.onNarration((message) => {
      if (!settingsStore.get('voice.narration')) return;
      if (agentStore.getAgent(message.agentId)?.config.voiceMuted) return;
      scene.showCaption(message.agentId, message.caption, captionDuration(message.caption));
    });
  }, [scene]);

  // Beans arrived (a read-only wallet broadcast): a tiny "+18" rises over the buddy that earned it
  useEffect(() => {
    if (!scene) return;
    beansStore.startArrivals();
    return beansStore.subscribeArrivals((plan) => scene.showGains(plan));
  }, [scene]);

  // A guard rule stopped something
  useEffect(() => {
    if (!scene) return;
    return agentStore.subscribeEvents((agent, event) => {
      if (event?.type !== 'guard_block') return;
      const reason = event.payload.reason.replace(/\s+/g, ' ').trim();
      const text = `Guard stepped in: ${reason.length > 80 ? `${reason.slice(0, 79)}…` : reason}`;
      scene.showCaption(agent.config.id, text, captionDuration(text));
    });
  }, [scene]);

  const needyKey = interactiveKey(agents, calls.ringing?.agentId ?? null);
  const prevNeedy = useRef('');
  useEffect(() => {
    const now = new Set(needyKey ? needyKey.split(',') : []);
    const dropped = new Set(prevNeedy.current ? prevNeedy.current.split(',') : []);
    prevNeedy.current = needyKey;
    for (const id of [...dropped]) if (now.has(id)) dropped.delete(id);
    const hovered = hoveredRef.current;
    const hit =
      (hovered !== null && dropped.has(hovered)) || (cardId !== null && dropped.has(cardId));
    // A drag in progress is not cut off: it ends with the button (the drop releases the window
    // itself)
    if (!hit || scene?.dragging) return;
    hoveredRef.current = null;
    scene?.setHovered(null);
    intent.current.dismiss();
    intent.current.pointerOver(null, performance.now());
    setHoverActive(intent.current.active);
    setCardId(null);
    setCloses((n) => n + 1);
  }, [needyKey, scene, cardId]);

  // Diagnostics for the end-to-end checks (read-only numbers and a few drawing-only hooks)
  useEffect(() => {
    window.__crewOverlay = {
      stats: () => scene?.stats() ?? null,
      rendering: use3d ? '3d' : '2d',
      simulateCursor: (x, y = 100, idle = null) =>
        scene?.setCursor(x === null ? null : { x, y }, idle),
      addBuddies: (count) => scene?.debugAddBuddies(count) ?? [],
      play: (agentId, behavior) => scene?.debugPlay(agentId, behavior) ?? false,
      setVisual: (agentId, visual, label) =>
        scene?.debugSetVisual(
          agentId,
          visual as Parameters<OverlayScene['debugSetVisual']>[1],
          label,
        ),
      freeze: (on) => scene?.debugFreeze(on),
      sim: scene?.sim ?? null,
      hitTest: (x, y) => scene?.hitTest(x, y) ?? null,
      dragging: () => scene?.dragging === true,
      circleOf: (agentId) => scene?.stats().buddies.find((b) => b.id === agentId)?.circle ?? null,
      animalRef: (agentId, ref) => scene?.debugAnimalRef(agentId, ref) ?? false,
      feet: (agentId) => scene?.debugFeet(agentId) ?? [],
      react: (agentId, kind) =>
        scene?.debugReact(agentId, kind as Parameters<OverlayScene['debugReact']>[1]) ?? 'skip',
      reactions: () => [...(scene?.reactions.played ?? [])],
      frameCosts: () => scene?.debugFrameCosts() ?? [],
    };
  }, [scene, use3d]);

  const hide = (mode: HideMode) => {
    setMenu(null);
    window.crew.hideBuddies(mode);
  };
  const menuAgent = menu ? agents.find((a) => a.config.id === menu.id) : null;

  return (
    <div className="overlay-root">
      {use3d ? (
        <DeskStage
          quality={quality === 'low' ? 'low' : 'high'}
          display={display}
          onScene={setScene}
          onFail={onStageFail}
        />
      ) : (
        <PillStrip agents={deskBuddies.shown} onSelect={toggle} />
      )}
      {openAgent && placement && (
        <ChatBubble
          key={openAgent.config.id}
          agent={openAgent}
          placement={placement}
          onClose={close}
        />
      )}
      {openId === null && (
        <QuickReplyToasts
          anchorOf={anchorOf}
          onOpen={(id) => void open(id)}
          fallback={fallbackToast}
        />
      )}
      {cardId !== null &&
        openId === null &&
        !drawerOpen &&
        menu === null &&
        cardPlacement &&
        use3d &&
        agents.some((a) => a.config.id === cardId) && (
          <HoverCard
            key={cardId}
            agent={agents.find((a) => a.config.id === cardId)!}
            placement={cardPlacement}
            onPointer={(inside) => {
              intent.current.cardPointer(inside, performance.now());
              setHoverActive(intent.current.active);
            }}
            onFocusChange={(focused) => intent.current.cardFocus(focused, performance.now())}
            onExpand={(id) => {
              const a = agents.find((x) => x.config.id === id);
              void openDrawer(a && a.pendingApprovals.length > 0 ? 'approvals' : 'now', id);
            }}
          />
        )}
      {(drawerOpen || pinned) && (
        <Drawer
          mode={pinned ? 'side' : 'drawer'}
          agents={agents}
          tab={tab}
          agentId={monitorAgent}
          onTab={setTab}
          onAgent={setMonitorAgent}
          onClose={() => void closeDrawer()}
          onPinToggle={() => setPanelEdge(pinned ? 'off' : 'right')}
          edge={panelEdge}
          onFlipEdge={() => setPanelEdge(panelEdge === 'left' ? 'right' : 'left')}
        />
      )}
      {!drawerOpen && (
        <MoreBuddies
          hidden={deskBuddies.hidden}
          onOpen={(id) => void openDrawer('now', id)}
          clearEdge={pinned ? (panelEdge === 'right' ? 'right' : 'left') : null}
          onFloorZone={reportFloorZone}
        />
      )}
      {calls.ringing && (
        <IncomingCallCard call={calls.ringing} waiting={calls.queue.length} compact />
      )}
      {!drawerOpen && (
        <NeedsStrip
          agents={agents}
          onOpen={(id) => void openDrawer('approvals', id)}
          clearEdge={pinned ? (panelEdge === 'right' ? 'right' : 'left') : null}
          onFloorZone={reportFloorZone}
        />
      )}
      {menu && (
        <BuddyMenu
          x={menu.x}
          y={menu.y}
          agentName={menuAgent?.config.name ?? 'this buddy'}
          onChat={() => {
            const id = menu.id;
            closeMenu();
            void open(id);
          }}
          watch={
            menuAgent && (menuAgent.busy || watchedIds.includes(menu.id))
              ? {
                  on: watchedIds.includes(menu.id),
                  onToggle: () => {
                    const id = menu.id;
                    closeMenu();
                    void window.crew.toggleDoneWatch(id);
                  },
                }
              : null
          }
          onHide={hide}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}
