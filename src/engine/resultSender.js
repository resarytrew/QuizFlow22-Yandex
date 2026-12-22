// Also embedded verbatim in the self-contained templates. Keep this function dependency-free.
export function createResultSender() {
  let submitted = false;
  let sending = false;
  let sessionId;
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:fixed;bottom:1rem;left:50%;transform:translateX(-50%);max-width:95vw;z-index:2147483647;background:#fff;color:#172b2c;padding:.75rem;border-radius:.5rem;font:15px/1.5 system-ui;box-shadow:0 2px 12px #0003';
  function show(message, retry) {
    status.textContent = message;
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.style.cssText = 'margin-left:8px;padding:6px;color:#004a49;text-decoration:underline';
      button.textContent = 'Повторить';
      button.onclick = retry;
      status.appendChild(button);
    }
    document.body.appendChild(status);
  }
  return function send(base, payload, onSaved) {
    if (submitted || sending || !payload.quiz_id) return;
    if (!base || location.protocol === 'file:') {
      show('Автономный режим. Результат не отправлен.');
      return;
    }
    sessionId ||= payload.session_id || (globalThis.crypto?.randomUUID?.() ?? 'anon_' + Date.now() + '_' + Math.random().toString(36).slice(2));
    // Reuse the same receipt key and body if the response is lost after COMMIT.
    const submissionId = payload.submission_id || globalThis.crypto?.randomUUID?.();
    const body = JSON.stringify({ ...payload, session_id: sessionId, submission_id: submissionId });
    async function attempt() {
      if (submitted || sending) return;
      sending = true;
      show('Отправляем результат…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        // Firefox checks keepalive requests against about:srcdoc instead of the
        // inherited origin. A regular fetch respects 'self' on local HTTP.
        const localFrame = location.href === 'about:srcdoc' && document.baseURI.startsWith('http:');
        const response = await fetch(base + '/results', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body, keepalive: !localFrame && new Blob([body]).size < 60000, signal: controller.signal,
        });
        if (response.status === 409) {
          show('Для этой сессии уже есть результат. Новая запись не подтверждена.', attempt);
          return;
        }
        if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) throw Error();
        const data = await response.json();
        if (!data.id || data.session_id !== sessionId) throw Error();
        submitted = true;
        status.remove();
        onSaved?.();
      } catch {
        show('Не удалось подтвердить сохранение результата.', attempt);
      } finally {
        clearTimeout(timeout);
        sending = false;
      }
    }
    return attempt();
  };
}

// A queued beacon isn't a delivery receipt. Keep the most recent route
// entries within the keepalive budget without mutating the player's data.
export function sendQuizExit(base, payload) {
  if (!base || !payload.quiz_id || !navigator.sendBeacon || location.protocol === 'file:') return false;
  const exit = {...payload, results_data: {...payload.results_data, abandoned:true}};
  const size = body => new Blob([body]).size;
  let body = JSON.stringify(exit);
  while (size(body) > 60000 && exit.path_data.length > 1) {
    exit.path_data = exit.path_data.slice(Math.floor(exit.path_data.length / 2));
    body = JSON.stringify(exit);
  }
  if (size(body) > 60000) {
    exit.results_data.variables = {};
    exit.path_data = exit.path_data.map(({nodeId, timestamp}) => ({nodeId, timestamp}));
    exit.participant_name = String(exit.participant_name || 'Guest').slice(0, 200);
    body = JSON.stringify(exit);
  }
  if (size(body) > 60000) return false;
  try {
    return navigator.sendBeacon(base + '/results', body);
  } catch {
    console.warn('[Quiz] Не удалось отправить данные о выходе.');
    return false;
  }
}
