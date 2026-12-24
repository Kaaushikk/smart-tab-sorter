import { readWindow } from './browser';
import type { Group, MemoryCommand, MemoryResult, Tab, WakeAction } from './types';

export async function wakeGroup(command: WakeAction & { windowId: number }): Promise<{ message: string }> {
  const { tabs, groups } = await readWindow(command.windowId);
  if (!groups.some(group => group.id === command.groupId)) throw new Error('That group is no longer in this window.');
  const target = tabs.filter(tab => tab.groupId === command.groupId);
  let started = 0, alreadyLoaded = 0;
  for (const before of target) {
    try {
      const current = await chrome.tabs.get(before.id);
      if (current.windowId !== command.windowId || current.groupId !== command.groupId || current.url !== before.url || current.incognito) continue;
      if (!current.discarded) { alreadyLoaded++; continue; }
      if (!/^https?:\/\//i.test(current.url ?? '')) continue;
      await chrome.tabs.reload(before.id);
      started++;
    } catch {
      // A page can close or move while loading the group.
    }
  }
  return { message: `Started loading ${started} pages in this group · ${alreadyLoaded} already loaded · ${target.length - started - alreadyLoaded} unavailable. Wait for pages to finish loading, then record the browser's memory usage. Tabs keep their positions.` };
}

type SleepState = Partial<Pick<chrome.tabs.Tab, 'active' | 'pinned' | 'audible' | 'discarded' | 'autoDiscardable' | 'incognito' | 'url'>>;
export const SLEEP_IDLE_MINUTES = 30;

export function canSleep(tab: SleepState): boolean {
  return !tab.active && !tab.pinned && !tab.audible && !tab.discarded && !tab.incognito &&
    tab.autoDiscardable !== false && /^https?:\/\//i.test(tab.url ?? '');
}

function isIdle(tab: SleepState & { lastAccessed?: number }, now: number): boolean {
  const last = tab.lastAccessed;
  return canSleep(tab) && typeof last === 'number' && Number.isFinite(last) && last > 0 &&
    now - last >= SLEEP_IDLE_MINUTES * 60_000;
}

export function suggestSleepGroups(tabs: Tab[], groups: Group[], now = Date.now()) {
  const loadedByGroup = new Map<number, Tab[]>();
  for (const tab of tabs) {
    if (tab.groupId < 0 || tab.discarded) continue;
    const members = loadedByGroup.get(tab.groupId) ?? [];
    members.push(tab);
    loadedByGroup.set(tab.groupId, members);
  }
  return groups.flatMap(group => {
    const loaded = loadedByGroup.get(group.id);
    if (!loaded?.length || !loaded.every(tab => isIdle(tab, now))) return [];
    const lastUsed = loaded.reduce((latest, tab) => Math.max(latest, tab.lastAccessed ?? 0), 0);
    return [{ id: group.id, title: group.title, count: loaded.length, lastUsed }];
  }).sort((a, b) => b.count - a.count || a.lastUsed - b.lastUsed);
}

async function tabsInRegularWindows(): Promise<chrome.tabs.Tab[]> {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'], populate: true });
  return windows.flatMap(win => {
    if (win.type !== 'normal' || win.incognito || win.id === undefined) return [];
    return (win.tabs ?? []).filter(tab => tab.windowId === win.id && !tab.incognito);
  });
}

export async function sleepTabs(command: MemoryCommand): Promise<MemoryResult> {
  if (!chrome.tabs.discard) throw new Error('This browser does not support unloading tabs.');
  if (!['selected', 'group', 'inactive', 'all-windows'].includes(command.scope)) throw new Error('Choose which tabs to unload.');
  const allWindows = command.scope === 'all-windows';
  const onlyIdle = command.scope === 'group' && command.onlyIdle === true;
  const { tabs, groups } = allWindows
    ? { tabs: await tabsInRegularWindows(), groups: [] }
    : await readWindow(command.windowId, { includeLastAccessed: onlyIdle });
  let target: (Tab | chrome.tabs.Tab)[] = tabs;
  if (command.scope === 'selected') {
    if (!Array.isArray(command.tabIds) || !command.tabIds.length || command.tabIds.some(id => !Number.isInteger(id) || id < 0)) {
      throw new Error('Select at least one tab to unload.');
    }
    const ids = new Set(command.tabIds);
    target = tabs.filter(tab => tab.id !== undefined && ids.has(tab.id));
    if (target.length !== ids.size) throw new Error('Selected tabs changed or moved. Reopen Free memory and try again.');
  }
  if (command.scope === 'group') {
    if (!groups.some(group => group.id === command.groupId)) throw new Error('That group is no longer in this window.');
    target = tabs.filter(tab => tab.groupId === command.groupId);
  }
  const now = Date.now();
  if (onlyIdle && target.some(tab => !tab.discarded && !isIdle(tab, now))) {
    throw new Error('This group has a recently used or protected tab. Review it before putting it to sleep.');
  }
  let discarded = 0, alreadySleeping = 0, keptAwake = 0, reloaded = 0;
  for (const before of target) {
    if (before.id === undefined) continue;
    if (before.discarded) {
      alreadySleeping++;
      continue;
    }
    if (!canSleep(before)) {
      keptAwake++;
      continue;
    }
    try {
      const current = await chrome.tabs.get(before.id);
      if (current.windowId !== before.windowId || current.url !== before.url) continue;
      if (command.scope === 'group' && current.groupId !== command.groupId) continue;
      if (current.discarded) {
        alreadySleeping++;
        continue;
      }
      if (!canSleep(current) || (onlyIdle && !isIdle(current, now))) {
        keptAwake++;
        continue;
      }
      const result = await chrome.tabs.discard(before.id);
      if (result?.discarded) {
        const after = await chrome.tabs.get(before.id);
        if (after.windowId !== before.windowId || after.url !== before.url) continue;
        if (after.discarded) discarded++;
        else reloaded++;
      }
    } catch {
      // A tab can close, move, or become ineligible while this request is running.
    }
  }
  const skipped = target.length - discarded;
  const unavailable = skipped - alreadySleeping - keptAwake - reloaded;
  const windowCount = allWindows ? new Set(target.map(tab => tab.windowId)).size : 0;
  const scope = allWindows ? ` across ${windowCount} regular window${windowCount === 1 ? '' : 's'}` : '';
  const breakdown = [`${discarded} newly asleep`, `${alreadySleeping} already asleep`, `${keptAwake} kept awake`];
  if (reloaded) breakdown.push(`${reloaded} woke up again`);
  if (unavailable) breakdown.push(`${unavailable} could not unload`);
  return {
    discarded, skipped,
    message: `Checked ${target.length} tab${target.length === 1 ? '' : 's'}${scope}. ${breakdown.join(' · ')}.`,
  };
}
