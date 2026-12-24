import '../style.css';
import { el } from '../lib/ui';
import { saveSettings, settings } from '../lib/storage';
import { chatgptSettings } from '../options/chatgpt';

const app = document.querySelector<HTMLElement>('#app')!;
app.className = 'connect';
app.append(el('h1', 'Connect ChatGPT'), el('p', 'Sign in to add AI grouping suggestions.'));

async function init(): Promise<void> {
  const saved = await settings();
  const connection = chatgptSettings(saved.chatgptKey, saved.chatgptModel, async (chatgptKey, chatgptModel) => {
    await saveSettings({ ...await settings(), provider: 'chatgpt', chatgptKey, chatgptModel });
  }, 'Connected. Close this window, open Tab Sorter, and choose Organize tabs.');
  app.append(connection.panel);
  await connection.refresh();
}
void init().catch(() => { app.append(el('p', 'Could not load your saved connection. Reopen this window to try again.')); });
