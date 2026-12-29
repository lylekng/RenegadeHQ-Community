// Shared by desktop and mobile. Realtime invalidates REST snapshots.
window.HQSync = (() => {
  function valid(url, key) {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) || typeof key !== 'string') return false;
    if (/^sb_publishable_[\w-]{12,}$/.test(key)) return true;
    try {
      const parts = key.split('.');
      return parts.length === 3 && JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon';
    } catch { return false; }
  }
  function headers(key,t) {
    return { ...(t?{'x-rhq-invite':t}:{}), apikey:key, ...(key.startsWith('sb_publishable_') ? {} : { Authorization:'Bearer '+key }), 'Content-Type':'application/json' };
  }
  async function probe(url,key,t) {
    if (!valid(url,key)) throw Error('Use a hosted Supabase URL and a publishable or anon key.');
    await Promise.all(['messages','presence','channels'].map(async name => {
      const res = await fetch(url.replace(/\/$/,'')+'/rest/v1/rhq_'+name+(name==='channels'?'?select=id&limit=1':'?limit=0'), {headers:headers(key,t),signal:AbortSignal.timeout(8000)});
      const rows=await res.json(); if (!res.ok || !Array.isArray(rows) || (t && name==='channels' && !rows.length)) throw Error('Check the invite or run Setup SQL.');
    }));
  }
  function start(url,key,pull,status,invite) {
    let stopped=false, socket, retry, beat, next, busy=false, pending=false, live=false, delay=2000, ref=0;
    const topic='realtime:renegadehq';
    async function refresh() {
      if (stopped) return;
      if (busy) { pending=true; return; }
      busy=true;
      let ok=false;
      try { ok=await pull(); } catch {}
      busy=false;
      if (stopped) return;
      status(ok ? (live?'Realtime':'Polling') : 'Offline · retrying');
      next=setTimeout(refresh,pending?200:!ok?10000:live?30000:3000);
      pending=false;
    }
    function wake(){clearTimeout(next);refresh();}
    function connect(){
      if(stopped) return;
      const ws=socket=new WebSocket(url.replace(/^https/,'wss').replace(/\/$/,'')+'/realtime/v1/websocket?apikey='+encodeURIComponent(key)+'&vsn=1.0.0');
      const send=(topic,event,payload)=>ws.send(JSON.stringify({topic,event,payload,ref:String(++ref)}));
      let join, last=Date.now();
      beat=setInterval(()=>{
        if(Date.now()-last>45000) return ws.close();
        if(ws.readyState===1) send('phoenix','heartbeat',{});
      },20000);
      ws.onopen=()=>{
        send(topic,'phx_join',{config:{broadcast:{self:false},presence:{key:''},postgres_changes:
          ['rhq_messages','rhq_channels','rhq_presence'].map(table=>({event:'*',schema:'public',table}))}});
        join=String(ref);
      };
      ws.onmessage=e=>{
        if(stopped) return;
        let msg;
        try {msg=JSON.parse(e.data);} catch {return;}
        last=Date.now();
        if(msg.event==='phx_reply' && msg.ref===join){
          if(msg.payload.status!=='ok' || msg.payload.response?.postgres_changes?.length!==3) return ws.close();
          live=true; delay=2000; wake();
        }
        if(msg.event==='postgres_changes') wake();
        if(['phx_error','phx_close'].includes(msg.event) || (msg.event==='system' && msg.payload.status==='error')) ws.close();
      };
      ws.onclose=()=>{
        clearInterval(beat);
        if(stopped) return;
        live=false; wake(); retry=setTimeout(connect,delay); delay=Math.min(60000,delay*2);
      };
    }
    refresh(); if(!invite) connect();
    return ()=>{stopped=true;clearInterval(beat);clearTimeout(retry);clearTimeout(next);socket?.close();};
  }
  return {valid,headers,probe,start};
})();
