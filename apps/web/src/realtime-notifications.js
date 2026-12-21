// The wake-up contains no patient data; every refresh uses the existing API.
export function watchNotifications(api, refresh) {
  let stopped = false, socket, heartbeat, renewal, retry, ref = 0;
  const interval = setInterval(refresh, 30000); // fallback if Realtime is unavailable
  function close() {
    clearInterval(heartbeat); clearTimeout(renewal); clearTimeout(retry);
    if (socket) { socket.onclose = null; socket.close(); socket = undefined; }
  }
  async function connect() {
    close();
    try {
      const config = await api('/me/notifications/realtime-session');
      if (stopped || !config?.enabled) return;
      const origin = new URL(config.url);
      if (origin.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(origin.hostname) || origin.port || origin.username || origin.password) return;
      const endpoint = new URL('/realtime/v1/websocket', origin);
      endpoint.protocol = 'wss:';
      endpoint.searchParams.set('apikey', config.publishableKey);
      endpoint.searchParams.set('vsn', '1.0.0');
      const current = new WebSocket(endpoint);
      socket = current;
      const topic = `realtime:${config.topic}`;
      const send = (topic, event, payload) => current.send(JSON.stringify({ topic, event, payload, ref: String(++ref) }));
      current.onopen = () => {
        send(topic, 'phx_join', { config: { private: true, broadcast: { ack: false, self: false } }, access_token: config.token });
        heartbeat = setInterval(() => { if (current.readyState === WebSocket.OPEN) send('phoenix', 'heartbeat', {}); }, 25000);
      };
      current.onmessage = ({ data }) => {
        if (stopped || current !== socket) return;
        try {
          const message = JSON.parse(data);
          if (message.topic === topic && message.event === 'broadcast' && message.payload?.event === 'refresh') refresh();
          if (message.topic === topic && message.event === 'phx_reply' && message.payload?.status === 'ok') refresh();
        } catch { /* Ignore malformed signals. */ }
      };
      current.onclose = () => { if (!stopped && current === socket) retry = setTimeout(connect, 10000); };
      current.onerror = () => current.close();
      renewal = setTimeout(connect, Math.max(30000, (config.expiresIn - 30) * 1000));
    } catch { if (!stopped) retry = setTimeout(connect, 30000); }
  }
  void connect();
  return () => { stopped = true; close(); clearInterval(interval); };
}
