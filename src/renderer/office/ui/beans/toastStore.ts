// Drives the achievement toast

import { useSyncExternalStore } from 'react';
import { beansStore } from '../../../shared/beans/beansStore';
import { ToastQueue, type ToastItem, type ToastView } from '../../../shared/beans/toastQueue';

const IDLE: ToastView = { item: null, phase: null, waiting: 0 };

class ToastStore {
  private readonly queue = new ToastQueue();
  private view: ToastView = IDLE;
  private readonly listeners = new Set<() => void>();
  private timer = 0;
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    beansStore.startArrivals();
    beansStore.subscribeAchievements((a) => {
      this.queue.push(
        { id: a.id, title: a.title, description: a.description, reward: a.reward, icon: a.icon },
        performance.now(),
      );
      this.refresh();
    });
  }

  notify(item: ToastItem): void {
    this.start();
    this.queue.push(item, performance.now());
    this.refresh();
  }

  dismiss(): void {
    this.queue.dismiss(performance.now());
    this.refresh();
  }

  private refresh(): void {
    window.clearTimeout(this.timer);
    const now = performance.now();
    const next = this.queue.update(now);
    if (
      next.item !== this.view.item ||
      next.phase !== this.view.phase ||
      next.waiting !== this.view.waiting
    ) {
      this.view = next;
      for (const l of [...this.listeners]) l();
    }
    const wait = this.queue.nextChangeIn(now);
    if (wait !== null) this.timer = window.setTimeout(() => this.refresh(), Math.max(16, wait));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ToastView => this.view;
}

export const toastStore = new ToastStore();

export function useToast(): ToastView {
  return useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot);
}
