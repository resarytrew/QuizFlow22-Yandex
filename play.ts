import { loadQuizForPlayer } from './services/loadQuizForPlayer';

async function start() {
  const query = new URLSearchParams(location.search);
  const hash = location.hash.replace(/^#\/?(?:play\/)?/, '');
  const id = query.get('play') || hash;
  const result = await loadQuizForPlayer(id);
  if (!result.ok) {
    const message = document.createElement('p');
    message.role = 'alert';
    message.textContent = result.message;
    const retry = document.createElement('button');
    retry.textContent = 'Повторить';
    retry.onclick = () => location.reload();
    document.getElementById('root')?.replaceChildren(message, retry);
    return;
  }
  document.open();
  document.write(result.quiz.html.replace(/<head>/i, '<head><meta name="robots" content="noindex,follow">'));
  document.close();
}

void start();
