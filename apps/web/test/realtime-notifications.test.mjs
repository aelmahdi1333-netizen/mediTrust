import test from 'node:test';
import assert from 'node:assert/strict';
import { watchNotifications } from '../src/realtime-notifications.js';

test('private realtime joins use authenticated session and ignore signals from other topics', async ()=>{
  const previous = globalThis.WebSocket;
  const instances = [];
  class Socket {
    static OPEN=1;
    constructor(url){this.url=url;this.readyState=1;this.sent=[];instances.push(this);}
    send(body){this.sent.push(JSON.parse(body));}
    close(){this.closed=true;}
  }
  globalThis.WebSocket=Socket;
  let refreshes=0, endpoint;
  const stop=watchNotifications(async path=>{
    endpoint=path;
    return {enabled:true,url:'https://test-only.supabase.co',publishableKey:'test-only',topic:'notifications:test',token:'test-token',expiresIn:240};
  },()=>refreshes++);
  try {
    await Promise.resolve(); await Promise.resolve();
    assert.equal(endpoint,'/me/notifications/realtime-session');
    assert.equal(instances.length,1);
    const socket=instances[0];
    assert.equal(socket.url.protocol,'wss:');
    socket.onopen();
    assert.equal(socket.sent[0].payload.config.private,true);
    assert.equal(socket.sent[0].payload.access_token,'test-token');
    socket.onmessage({data:JSON.stringify({topic:'realtime:notifications:other',event:'broadcast',payload:{event:'refresh'}})});
    assert.equal(refreshes,0);
    socket.onmessage({data:JSON.stringify({topic:'realtime:notifications:test',event:'broadcast',payload:{event:'refresh'}})});
    assert.equal(refreshes,1);
    stop();
    assert.equal(socket.closed,true);
  } finally {stop();globalThis.WebSocket=previous;}
});
