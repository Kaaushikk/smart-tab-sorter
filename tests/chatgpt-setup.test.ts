import { afterEach, expect, it, vi } from 'vitest';
import { chatgptSettings } from '../src/options/chatgpt';
import { CHATGPT_HELPER, CHATGPT_PERMISSION } from '../src/lib/chatgpt';

class ElementStub {
  value = '';
  textContent = '';
  children: ElementStub[] = [];
  private onClick?: () => void;
  append(...children: ElementStub[]): void { this.children.push(...children); }
  replaceChildren(...children: ElementStub[]): void { this.children = children; }
  setAttribute(): void {}
  addEventListener(event: string, callback: () => void): void { if (event === 'click') this.onClick = callback; }
  click(): void { this.onClick?.(); }
}

afterEach(() => vi.unstubAllGlobals());

it('pairs a new browser and saves a model without signing in again when the helper already has an account', async () => {
  vi.stubGlobal('document', { createElement: () => new ElementStub() });
  const request = vi.fn().mockResolvedValue(true), create = vi.fn().mockResolvedValue({});
  vi.stubGlobal('chrome', {
    permissions: { request }, tabs: { create },
    storage: { local: { get: vi.fn().mockResolvedValue({ chatgptWelcome: true }) } },
  });
  const key = 'k'.repeat(43), secret = 's'.repeat(43);
  const approvalUrl = CHATGPT_HELPER + '/pair/approve/' + 'a'.repeat(43);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ approvalUrl, secret }))
    .mockResolvedValueOnce(Response.json({ key }))
    .mockResolvedValueOnce(Response.json({
      active: 'saved', connected: true, accounts: [{ id: 'saved', label: 'Test account' }],
      models: [{ id: 'other', name: 'Other' }, { id: 'gpt-6.1-sol', name: 'Sol' }],
    }));
  vi.stubGlobal('fetch', fetcher);
  const activate = vi.fn().mockResolvedValue(undefined);
  const { panel } = chatgptSettings('', '', activate);
  const controls = (panel as unknown as ElementStub).children[1];
  const connect = controls.children.find(child => child.textContent === 'Continue with ChatGPT');
  expect(connect).toBeDefined();
  connect!.click();

  await vi.waitFor(() => expect(activate).toHaveBeenCalledWith(key, 'gpt-6.1-sol'));
  expect(request).toHaveBeenCalledWith({ origins: [CHATGPT_PERMISSION] });
  expect(create).toHaveBeenCalledExactlyOnceWith({ url: approvalUrl });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/pair/start', '/pair/redeem', '/status'].map(path => CHATGPT_HELPER + path));
});

it('opens sign-in for a rejected saved session and saves the connection after renewal', async () => {
  vi.stubGlobal('document', { createElement: () => new ElementStub() });
  const create = vi.fn().mockResolvedValue({});
  vi.stubGlobal('chrome', {
    permissions: { request: vi.fn().mockResolvedValue(true) }, tabs: { create },
    storage: { local: { get: vi.fn().mockResolvedValue({ chatgptWelcome: true }) } },
  });
  const key = 'k'.repeat(43), url = 'https://auth.openai.com/api/accounts/authorize?state=test';
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({
      active: 'saved', connected: false, accounts: [{ id: 'saved', label: 'Test account' }], models: [],
      message: 'OpenAI could not authorize this session. Continue with ChatGPT to try again.',
    }))
    .mockResolvedValueOnce(Response.json({ url, attemptId: 'test' }))
    .mockResolvedValueOnce(Response.json({
      active: 'saved', connected: true, accounts: [{ id: 'saved', label: 'Test account' }],
      models: [{ id: 'test-model', name: 'Test model' }], signIn: { id: 'test', status: 'connected' },
    }));
  vi.stubGlobal('fetch', fetcher);
  const activate = vi.fn().mockResolvedValue(undefined);
  const { panel } = chatgptSettings(key, '', activate);
  const controls = (panel as unknown as ElementStub).children[1];
  controls.children.find(child => child.textContent === 'Continue with ChatGPT')!.click();
  await vi.waitFor(() => expect(activate).toHaveBeenCalledWith(key, 'test-model'));
  expect(create).toHaveBeenCalledExactlyOnceWith({ url });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    CHATGPT_HELPER + '/status', CHATGPT_HELPER + '/signin?account=saved', CHATGPT_HELPER + '/status',
  ]);
});
