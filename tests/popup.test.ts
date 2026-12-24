import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULTS } from '../src/lib/storage';
import type { Command, Strategy } from '../src/lib/types';

class ElementStub {
  textContent = '';
  hidden = false;
  dataset: Record<string, string> = {};
  children: (ElementStub | string)[] = [];
  private clickHandler?: () => void;
  constructor(readonly tag: string) {}
  append(...nodes: (ElementStub | string)[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: (ElementStub | string)[]): void { this.children = nodes; }
  setAttribute(): void {}
  addEventListener(event: string, listener: () => void): void { if (event === 'click') this.clickHandler = listener; }
  click(): void { this.clickHandler?.(); }
  querySelectorAll(): ElementStub[] { return []; }
  get childElementCount(): number { return this.children.filter(node => typeof node !== 'string').length; }
  get text(): string { return this.textContent + this.children.map(child => typeof child === 'string' ? child : child.text).join(''); }
  get elements(): ElementStub[] {
    return [this, ...this.children.flatMap(child => typeof child === 'string' ? [] : child.elements)];
  }
}

afterEach(() => vi.unstubAllGlobals());

it.each(['none', 'chatgpt'] as const)('opens the popup with %s settings after loading window state', async provider => {
  vi.resetModules();
  const root = new ElementStub('main');
  vi.stubGlobal('document', {
    querySelector: () => root, createElement: (tag: string) => new ElementStub(tag), addEventListener: () => {},
  });
  const sendMessage = vi.fn(async (command: Command) => ({
    ok: true, value: command.type === 'aiStatus' ? null : {
      tabs: [], groups: [], strategies: [], snapshots: [], settings: { ...DEFAULTS, provider },
    },
  }));
  vi.stubGlobal('chrome', { windows: { getCurrent: async () => ({ id: 1 }) }, runtime: { sendMessage } });
  await import('../src/popup/index');
  await vi.waitFor(() => expect(root.text).toContain('0 tabs in this window'));
  expect(root.text).toContain('Sleep tabs across all windows');
  expect(root.text).toContain('Organize tabs');
  expect(root.text).toContain(provider === 'chatgpt' ? 'Using ChatGPT planManage usage' : 'On-device grouping');
  const results = root.elements.find(node => node.tag === 'section' && node.text.includes('On-device groupings'));
  expect(results?.hidden).toBe(true);
});

it.each(['success', 'older worker'] as const)('shows the %s result inside Free memory', async outcome => {
  vi.resetModules();
  const root = new ElementStub('main');
  vi.stubGlobal('document', {
    querySelector: () => root, createElement: (tag: string) => new ElementStub(tag), addEventListener: () => {},
  });
  const state = { tabs: [], groups: [], strategies: [], snapshots: [], settings: DEFAULTS };
  const message = 'Checked 5 tabs across 2 regular windows. 3 newly asleep · 1 already asleep · 1 kept awake.';
  const reload = vi.fn();
  const sendMessage = vi.fn(async (command: Command) => {
    if (command.type === 'sleep') {
      return outcome === 'older worker' ? { ok: false, error: 'Choose which tabs to unload.' }
        : { ok: true, value: { discarded: 3, skipped: 2, message } };
    }
    return { ok: true, value: command.type === 'aiStatus' ? null : state };
  });
  vi.stubGlobal('chrome', { windows: { getCurrent: async () => ({ id: 1 }) }, runtime: { sendMessage, reload } });
  await import('../src/popup/index');
  await vi.waitFor(() => expect(root.text).toContain('0 tabs in this window'));
  const panel = root.children.find(node => node instanceof ElementStub && node.tag === 'details') as ElementStub;
  const controls = panel.children.find(node => node instanceof ElementStub && node.tag === 'div') as ElementStub;
  const index = controls.children.findIndex(node => node instanceof ElementStub && node.text === 'Sleep tabs across all windows');
  const sleepButton = controls.children[index] as ElementStub;
  const status = controls.children[index + 1] as ElementStub;
  const reloadButton = controls.children[index + 2] as ElementStub;
  expect(status.hidden).toBe(true);
  expect(reloadButton.hidden).toBe(true);
  sleepButton.click();
  expect(status.hidden).toBe(false);
  expect(status.text).toBe('Putting tabs to sleep across all windows…');
  const expected = outcome === 'older worker' ? 'Reload Tab Sorter, then reopen the popup and try sleeping tabs again.' : message;
  await vi.waitFor(() => expect(status.text).toBe(expected));
  expect(sendMessage.mock.calls.filter(([command]) => command.type === 'sleep')).toEqual([[{ type: 'sleep', scope: 'all-windows', windowId: 1 }]]);
  expect(reload).not.toHaveBeenCalled();
  if (outcome === 'older worker') {
    expect(reloadButton.hidden).toBe(false);
    reloadButton.click();
    expect(reload).toHaveBeenCalledOnce();
  } else {
    expect(reloadButton.hidden).toBe(true);
  }
});

it('shows returned AI groupings below the suggest button and above local strategies', async () => {
  vi.resetModules();
  const root = new ElementStub('main');
  vi.stubGlobal('document', {
    querySelector: () => root, createElement: (tag: string) => new ElementStub(tag),
    createTextNode: (text: string) => text, addEventListener: () => {},
  });
  const local: Strategy = { id: 'website', label: 'By website', description: '', groups: [] };
  const ai: Strategy = { id: 'ai:topic', label: 'By topic', description: '', groups: [{ name: 'Reading', color: 'blue', tabIds: [1] }] };
  const state = { tabs: [], groups: [], strategies: [local], snapshots: [], settings: { ...DEFAULTS, provider: 'chatgpt' } };
  const sendMessage = vi.fn(async (command: Command) => ({
    ok: true, value: command.type === 'aiStatus' ? null
      : command.type === 'suggest' ? { state: { ...state, strategies: [local, ai] } } : state,
  }));
  vi.stubGlobal('chrome', { windows: { getCurrent: async () => ({ id: 1 }) }, runtime: { sendMessage } });
  await import('../src/popup/index');
  await vi.waitFor(() => expect(root.text).toContain('By website'));
  const elements = root.elements;
  const buttonIndex = elements.findIndex(node => node.tag === 'button' && node.text === 'Organize tabs');
  const resultsIndex = elements.findIndex(node => node.tag === 'section' && node.text === 'Suggested groupings');
  const localIndex = elements.findIndex(node => node.tag === 'section' && node.text.startsWith('On-device groupingsBy website'));
  expect(elements[resultsIndex].hidden).toBe(true);
  elements[buttonIndex].click();
  expect(sendMessage.mock.calls.some(([command]) => command.type === 'suggest')).toBe(false);
  root.elements.find(node => node.tag === 'button' && node.text === 'Ask AI for more ideas')!.click();
  await vi.waitFor(() => expect(elements[resultsIndex].text).toContain('By topic'));
  expect(elements[resultsIndex].text).toContain('Reading (1)');
  expect(elements[resultsIndex].hidden).toBe(false);
  expect(resultsIndex).toBeGreaterThan(buttonIndex);
  expect(localIndex).toBeGreaterThan(resultsIndex);
  expect(elements[localIndex].text).not.toContain('By topic');
});

it.each([
  { error: 'Could not reach the Tab Sorter ChatGPT helper. Start it and check the connection in Settings.', reconnect: true },
  { error: 'ChatGPT usage limit reached. Open Manage ChatGPT usage to review your plan or Tab Sorter limit.', reconnect: false },
])('keeps local previews usable and offers reconnection only when needed ($reconnect)', async ({ error, reconnect }) => {
  vi.resetModules();
  const root = new ElementStub('main');
  vi.stubGlobal('document', {
    querySelector: () => root, createElement: (tag: string) => new ElementStub(tag), addEventListener: () => {},
  });
  const plan: Strategy = { id: 'website', label: 'By website', description: 'On device', groups: [{ name: 'Reading', color: 'blue', tabIds: [1] }] };
  const state = { tabs: [], groups: [], strategies: [plan], snapshots: [], settings: { ...DEFAULTS, provider: 'chatgpt' } };
  const openOptionsPage = vi.fn(), create = vi.fn();
  const sendMessage = vi.fn(async (command: Command) => command.type === 'suggest'
    ? { ok: false, error }
    : { ok: true, value: command.type === 'aiStatus' ? null : state });
  vi.stubGlobal('chrome', { windows: { getCurrent: async () => ({ id: 1 }), create }, runtime: { sendMessage, openOptionsPage } });
  await import('../src/popup/index');
  await vi.waitFor(() => expect(root.text).toContain('0 tabs in this window'));
  const organize = root.elements.find(node => node.tag === 'button' && node.text === 'Organize tabs')!;
  organize.click();
  expect(sendMessage.mock.calls.some(([command]) => command.type === 'suggest')).toBe(false);
  root.elements.find(node => node.tag === 'button' && node.text === 'Ask AI for more ideas')!.click();
  await vi.waitFor(() => expect(root.text).toContain('On-device groupings are available below.'));
  const results = root.elements.find(node => node.tag === 'section' && node.text.includes('On-device groupings'))!;
  expect(results.hidden).toBe(false);
  const apply = root.elements.find(node => node.tag === 'button' && node.text === 'Apply grouping')!;
  expect(apply).toHaveProperty('disabled', false);
  expect(openOptionsPage).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(root.elements.find(node => node.tag === 'button' && node.text === 'Reconnect')!.hidden).toBe(!reconnect);
});
