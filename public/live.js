// Authenticated SSE over fetch keeps the seat credential out of URLs and logs.
export async function watchRoom(code, token, onPacket, signal) {
  const response = await fetch('/api/rooms/' + code + '/events', {
    headers: { Authorization: 'Bearer ' + token },
    signal,
    cache: 'no-store'
  });
  if (!response.ok || !response.body) throw new Error('暂时无法连接实时更新。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let end;
      while ((end = pending.indexOf('\n\n')) !== -1) {
        const message = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (message.startsWith('data: ')) onPacket(JSON.parse(message.slice(6)));
      }
    }
  } finally {
    reader.releaseLock();
  }
}
