// RenegadeHQ Mobile Companion PWA — Connects to your PC RenegadeHQ Supabase server
// via the exact same RHQ1:... Buddy Invite Code, plus offline Enfusion Ref, 16-Hex GUID,
// ArmaHQ/ReforgerMods Intel, AutoMod slur shield, and personal Tasks/Notes.

(() => {
  const STORE_KEY = 'renegadehq_mobile_v1';
  const THEMES = {
    blurple: '#5865f2',
    amber: '#e59a2e',
    crimson: '#e5383b',
    emerald: '#2ec46a',
    cyan: '#22b8cf'
  };

  // Same normalized zero-tolerance slur stems as PC AutoMod
  const SLURS = [
    'bmlnZ2Vy', 'bmlnZ2E=', 'bmlnZXI=', 'bmlnZ3Vy', 'ZmFnZ290', 'ZmFnZ2l0',
    'Y2hpbms=', 'Z29vaw==', 'c3BpYw==', 'a2lrZQ==', 'dHJhbm55', 'bWFyaWNvbg==', 'cmV0YXJk'
  ].map((b) => atob(b));

  const ENFUSION_REF = [
    {
      title: 'SCR_BaseGameMode — Player Spawn Hook',
      code: `modded class SCR_BaseGameMode {\n  override void OnPlayerSpawnFinalize_S(SCR_SpawnRequestComponent req, SCR_SpawnHandlerComponent h, SCR_SpawnData data, IEntity ent) {\n    super.OnPlayerSpawnFinalize_S(req, h, data, ent);\n    Print("[RNG] Spawned: " + ent);\n  }\n}`
    },
    {
      title: 'RplComponent — Server Authority Check',
      code: `RplComponent rpl = RplComponent.Cast(GetOwner().FindComponent(RplComponent));\nif (!rpl || rpl.IsMaster()) {\n  // Server-only logic\n}`
    },
    {
      title: 'Inventory — Spawn Item to Character',
      code: `SCR_InventoryStorageManagerComponent inv = SCR_InventoryStorageManagerComponent.Cast(ent.FindComponent(SCR_InventoryStorageManagerComponent));\nif (inv) inv.TrySpawnPrefabToStorage(prefabPath);`
    },
    {
      title: 'CallQueue — Delayed Timer (5s)',
      code: `GetGame().GetCallqueue().CallLater(MyCallback, 5000, false);`
    },
    {
      title: 'Workbench [Attribute] Slider & Checkbox',
      code: `[Attribute("100", UIWidgets.Slider, "Max Value", "0 200 5")]\nprotected float m_fMaxValue;`
    }
  ];

  let state = loadState();
  let activeChannel = 'general';
  let pollTimer = null, stopLive;
  let onlineMembers = [];

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      clientId: 'mob-' + Date.now().toString(36),
      name: 'MobileModder',
      status: 'Community',
      theme: 'blurple',
      cloud: { url: '', key: '', serverName: 'RenegadeHQ' },
      channels: ['general', 'enfusion-scripting', 'wip-showcase', 'bug-fixes', 'mod-releases'],
      messages: { general: [] },
      todos: [{ id: 't1', text: 'Say hello in #general', done: false }],
      note: ''
    };
  }

  function saveState() {
    try {localStorage.setItem(STORE_KEY, JSON.stringify(state));}
    catch {localStorage.setItem(STORE_KEY,JSON.stringify({...state,messages:{general:[]}}));}
  }

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g,'&quot;');
  }

  function toast(msg) {
    const el = document.getElementById('m-toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function isBlockedByAutoMod(text) {
    const norm = String(text || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/0/g, 'o').replace(/[1!|]/g, 'i').replace(/3/g, 'e')
      .replace(/[4@]/g, 'a').replace(/[5$]/g, 's').replace(/7/g, 't');
    const compact = norm.replace(/[^a-z]/g, '');
    const words = norm.split(/[^a-z]+/).filter(Boolean);
    return SLURS.some((s) => (s.length <= 4 ? words.includes(s) : compact.includes(s) || words.some((w) => w.includes(s))));
  }

  function applyTheme(key) {
    const color = THEMES[key] || THEMES.blurple;
    document.documentElement.style.setProperty('--accent-soft',color+'20');
    document.documentElement.style.setProperty('--accent', color);
    document.querySelectorAll('#m-theme-row .m-tdot').forEach((d) => {
      d.classList.toggle('active', d.dataset.theme === key);
    });
  }

  function isConnected() {
    return Boolean(window.HQSync.valid(state.cloud?.url,state.cloud?.key));
  }

  function cloudHeaders(){ return window.HQSync.headers(state.cloud.key,state.cloud.t); }

  function parseInvite(code) {
    try {
      const t = String(code || '').trim();
      if (!t.startsWith('RHQ1:')) return null;
      const obj = JSON.parse(decodeURIComponent(escape(atob(t.slice(5)))));
      return window.HQSync.valid(obj?.u,obj?.k) ? obj : null;
    } catch {
      return null;
    }
  }

  async function syncPull() {
    if (!isConnected()) return;
    const base = state.cloud.url.replace(/\/$/, '');
    try {
      const target=state.cloud;
      const [mRes, pRes, cRes] = await Promise.all([
        
        fetch(`${base}/rest/v1/rhq_messages?order=created_at.desc,id.desc&limit=150`, { headers: cloudHeaders(), signal:AbortSignal.timeout(10000) }),
        fetch(`${base}/rest/v1/rhq_presence?order=last_seen.desc&limit=30`, { headers: cloudHeaders(), signal:AbortSignal.timeout(10000) }),
        fetch(base+'/rest/v1/rhq_channels?select=id&access=eq.public&limit=50',{headers:cloudHeaders(),signal:AbortSignal.timeout(10000)})
      ]);
      if(target!==state.cloud) return false;
      if(cRes.ok){
        const ids=(await cRes.json()).map(r=>r.id).filter(id=>/^[a-z0-9-]{1,64}$/.test(id) && !(id in Object.prototype));
        if(target.t && !ids.length)return false;
        if(ids.length && target===state.cloud){
          state.channels=ids;
          if(!ids.includes(activeChannel)) activeChannel=ids[0];
          renderChannels();
        }
      }
      if(target!==state.cloud)return false;
      if (mRes.ok) {
        const rows = await mRes.json();
        if (Array.isArray(rows)) {
          let changed = false;
          rows.reverse().forEach((r) => {
            if (!/^[a-z0-9-]{1,64}$/.test(r.channel_id) || r.channel_id in Object.prototype) return;
            if (!state.channels.includes(r.channel_id) || target!==state.cloud) return;
            if (!state.messages[r.channel_id]) state.messages[r.channel_id] = [];
            if (!state.messages[r.channel_id].some((m) => m.id === r.id)) {
              state.messages[r.channel_id].push({
                id: r.id,
                author: r.author,
                time: new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                text: [r.text,r.mod_card?.title,r.mod_card?.description,r.mod_card?.workshopId].filter(Boolean).join('\n'),
                imageUrl: /^data:image\/(jpeg|png|webp);base64,/i.test(r.image_data)?r.image_data:/^https:\/\//i.test(r.gif_url)?r.gif_url:null
              });
              changed = true;
            }
          });
          if (changed) {
            saveState();
            renderChannels();
            renderChat();
          }
        }
      }
      if (pRes.ok) {
        const pRows = await pRes.json();
        const cutoff = Date.now() - 45000;
        onlineMembers = (Array.isArray(pRows) ? pRows : []).filter(
          (p) => new Date(p.last_seen).getTime() >= cutoff
        );
        document.getElementById('m-online-pill').textContent = `${Math.max(1, onlineMembers.length)} Online`;
        const typers = onlineMembers
          .filter((p) => p.client_id !== state.clientId && p.typing_channel === activeChannel && p.typing_at && Date.now() - new Date(p.typing_at).getTime() < 6500)
          .map((p) => p.name);
        const tBar = document.getElementById('m-typing-bar');
        if (typers.length) {
          tBar.textContent = `${typers.join(', ')} is typing...`;
          tBar.classList.remove('hidden');
        } else {
          tBar.classList.add('hidden');
        }
      }
      return mRes.ok && pRes.ok;
    } catch {return false;}
  }

  async function sendHeartbeat() {
    if (!isConnected()) return;
    const base = state.cloud.url.replace(/\/$/, '');
    try {
      await fetch(`${base}/rest/v1/rhq_presence`, {
        method: 'POST',
        headers: { ...cloudHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          client_id: state.clientId,
          name: state.name || 'MobileModder',
          status: 'online',
          custom_status: state.status || 'On Mobile',
          last_seen: new Date().toISOString()
        })
      });
    } catch {}
  }

  function startSync() {
    document.getElementById('m-online-pill').hidden=!isConnected();
    stopLive?.();
    clearInterval(pollTimer);
    document.getElementById('m-conn-status').textContent = isConnected()
      ? `Live • ${state.cloud.serverName || 'Connected'}`
      : 'Local Mode';
    if (!isConnected()) return;
    sendHeartbeat();
    stopLive=window.HQSync.start(state.cloud.url,state.cloud.key,syncPull,mode=>{
      document.getElementById('m-conn-status').textContent=mode+' · '+state.cloud.serverName;
    },state.cloud.t);
    pollTimer=setInterval(sendHeartbeat,15000);
  }

  function renderChannels() {
    const sel = document.getElementById('m-channel-select');
    sel.innerHTML = state.channels.map((c) => `<option value="${esc(c)}" ${c === activeChannel ? 'selected' : ''}>#${esc(c)}</option>`).join('');
  }

  function renderChat() {
    const feed = document.getElementById('m-chat-feed');
    const msgs = state.messages[activeChannel] || [];
    if (!isConnected()&&!msgs.length) {
      feed.innerHTML='<div class="join-empty"><h2>Join the conversation</h2><p>Enter the invite from your host to see messages from the Windows and browser apps.</p><button class="m-btn m-btn-primary">Connect to chat</button></div>';
      feed.querySelector('button').onclick=()=>document.getElementById('m-btn-connect').click();
      return;
    }
    if (!msgs.length) {
      feed.innerHTML = `<div class="m-sub" style="margin:auto;text-align:center">No messages in #${esc(activeChannel)} yet.<br/>${isConnected()?'Send the first message below.':'Choose Connect and paste your invite to join chat.'}</div>`;
      return;
    }
    feed.innerHTML = msgs
      .map(
        (m) => `
      <div class="m-msg">
        <div class="m-msg-meta"><strong>${esc(m.author)}</strong><span class="m-sub">${esc(m.time)}</span></div>
        ${m.text ? `<div class="m-msg-body">${esc(m.text)}</div>` : ''}
        ${m.imageUrl ? `<img class="m-msg-img" src="${esc(m.imageUrl)}" alt="" />` : ''}
      </div>`
      )
      .join('');
    feed.scrollTop = feed.scrollHeight;
  }

  function renderRef() {
    const q = (document.getElementById('m-ref-search')?.value || '').trim().toLowerCase();
    const list = document.getElementById('m-ref-list');
    const items = ENFUSION_REF.filter((r) => !q || r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q));
    list.innerHTML = items
      .map(
        (r, i) => `
      <div class="m-card">
        <div class="m-row-between">
          <strong style="font-size:13px">${esc(r.title)}</strong>
          <button type="button" class="m-btn m-btn-primary m-btn-sm m-ref-copy" data-idx="${i}">Copy</button>
        </div>
        <pre class="m-code">${esc(r.code)}</pre>
      </div>`
      )
      .join('');

    if(!items.length)list.innerHTML='<p class="m-sub">No matching examples. Try Inventory or GameMode.</p>';
    list.querySelectorAll('.m-ref-copy').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await navigator.clipboard.writeText(items[Number(btn.dataset.idx)].code);
        toast('Snippet copied!');
      });
    });
  }

  function renderTodos() {
    const list = document.getElementById('m-todo-list');
    list.innerHTML = (state.todos || [])
      .map(
        (t) => `
      <div class="m-todo-row ${t.done ? 'done' : ''}" data-id="${t.id}">
        <input type="checkbox" ${t.done ? 'checked' : ''} class="m-tcheck" />
        <span style="flex:1">${esc(t.text)}</span>
        <button type="button" class="m-btn m-btn-ghost m-btn-sm m-tdel">&times;</button>
      </div>`
      )
      .join('');
    list.querySelectorAll('.m-todo-row').forEach((row) => {
      const id = row.dataset.id;
      const item = state.todos.find((x) => x.id === id);
      row.querySelector('.m-tcheck').addEventListener('change', (e) => {
        item.done = e.target.checked;
        saveState();
        renderTodos();
      });
      row.querySelector('.m-tdel').addEventListener('click', () => {
        state.todos = state.todos.filter((x) => x.id !== id);
        saveState();
        renderTodos();
      });
    });
  }

  function init() {
    applyTheme(state.theme);

    document.getElementById('move-pc')?.addEventListener('click',()=>{
      const name=document.getElementById('m-prof-name').value.trim();
      const status=document.getElementById('m-prof-status').value.trim();
      if(!name||name.length>80||status.length>500||isBlockedByAutoMod(name+' '+status))return toast('Check name and status');
      state.name=name;state.status=status;saveState();
      const profile={name,status,theme:state.theme};
      if(isConnected()&&state.cloud.t)profile.cloud={url:state.cloud.url,key:state.cloud.key,t:state.cloud.t};
      const code='RHQP1:'+btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(profile))));
      const output=document.getElementById('transfer-output');
      output.value=code;output.hidden=false;output.select();
      navigator.clipboard.writeText(code).then(()=>toast('Private code copied')).catch(()=>toast('Select and copy your code'));
      setTimeout(()=>{output.value='';output.hidden=true},60000);
    });
    document.getElementById('try-now')?.addEventListener('click',()=>{
      document.getElementById('m-modal-bg').classList.add('hidden');
      document.querySelector('[data-view="ref"]').click();
    });

    // Bottom tabs
    document.querySelectorAll('.m-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const v = tab.dataset.view;
        localStorage.setItem('rhq-last-view',v);
        document.querySelectorAll('.m-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.m-view').forEach((el) => el.classList.toggle('active', el.id === `m-view-${v}`));
      });
    });

    // Chat channel & send
    document.getElementById('m-channel-select').addEventListener('change', (e) => {
      activeChannel = e.target.value;
      document.getElementById('m-chat-input').placeholder = `Message #${activeChannel}...`;
      renderChat();
    });

    document.getElementById('m-chat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if(!isConnected()) return document.getElementById('m-modal-bg').classList.remove('hidden');
      const input = document.getElementById('m-chat-input');
      const text = input.value.trim();
      if (!text) return;
      if (isBlockedByAutoMod(text)) {
        toast('Blocked by RenegadeHQ AutoMod: Hate speech & slurs are prohibited.');
        return;
      }
      const msg = {
        id: 'mob-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
        author: state.name || 'MobileModder',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text
      };
      if (!state.messages[activeChannel]) state.messages[activeChannel] = [];
      state.messages[activeChannel].push(msg);
      input.value = '';
      saveState();
      renderChat();

      if (isConnected()) {
        const base = state.cloud.url.replace(/\/$/, '');
        fetch(`${base}/rest/v1/rhq_messages`, {
          method: 'POST',
          headers: cloudHeaders(),
          body: JSON.stringify({ id: msg.id, channel_id: activeChannel, author: msg.author, text: msg.text })
        }).then(res => { if (!res.ok) throw Error(); })
          .catch(() => toast('Message saved locally. Server delivery unconfirmed.'));
      }
    });

    // GUID generator
    document.getElementById('m-btn-guid').addEventListener('click', async () => {
      const b = new Uint8Array(8);
      crypto.getRandomValues(b);
      const guid = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      document.getElementById('m-guid-out').textContent = guid;
      try { await navigator.clipboard.writeText(guid); } catch {}
      toast(`Copied GUID: ${guid}`);
    });

    document.getElementById('m-ref-search').addEventListener('input', renderRef);

    // Intel Workshop Lookup
    document.getElementById('m-wid-go').addEventListener('click', () => {
      const id = document.getElementById('m-wid-input').value.trim().toUpperCase();
      if (!id) return toast('Enter a Workshop ID first');
      window.open(`https://reforgermods.net/mods/${encodeURIComponent(id)}`, '_blank', 'noopener');
    });

    // Profile, Themes, Todos, Note
    document.getElementById('m-prof-name').value = state.name || '';
    document.getElementById('m-prof-status').value = state.status || '';
    document.getElementById('m-note-box').value = state.note || '';

    document.querySelectorAll('#m-theme-row .m-tdot').forEach((d) => {
      d.addEventListener('click', () => {
        state.theme = d.dataset.theme;
        applyTheme(state.theme);
        saveState();
      });
    });

    document.getElementById('m-btn-save-prof').addEventListener('click', () => {
      const n = document.getElementById('m-prof-name').value.trim() || 'MobileModder';
      const st = document.getElementById('m-prof-status').value.trim();
      if (isBlockedByAutoMod(`${n} ${st}`)) return toast('Blocked by AutoMod');
      state.name = n;
      state.status = st;
      saveState();
      sendHeartbeat();
      toast('Profile saved!');
    });

    document.getElementById('m-todo-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('m-todo-in');
      state.todos.unshift({ id: 't-' + Date.now(), text: inp.value.trim(), done: false });
      inp.value = '';
      saveState();
      renderTodos();
    });

    document.getElementById('m-note-box').addEventListener('input', (e) => {
      state.note = e.target.value;
      saveState();
    });

    // Connect Modal

    const modalBg = document.getElementById('m-modal-bg');
    const last=localStorage.getItem('rhq-last-view');
    const view=['chat','ref','hub','intel'].includes(last)?last:(isConnected()?'chat':'ref');
    document.querySelector('[data-view="'+view+'"]').click();
    document.getElementById('move-link').onclick=()=>document.querySelector('[data-view="hub"]').click();

    document.getElementById('join-name').value=state.name==='MobileModder'?'':state.name;
    document.getElementById('m-btn-connect').addEventListener('click', () => modalBg.classList.remove('hidden'));
    document.getElementById('m-modal-close').addEventListener('click', () => modalBg.classList.add('hidden'));
    document.getElementById('m-btn-disconnect').addEventListener('click', () => {
      state.messages={general:[]};state.channels=['general'];activeChannel='general';renderChannels();renderChat();
      document.getElementById('transfer-output').value='';
      document.getElementById('transfer-output').hidden=true;
      state.cloud = { url: '', key: '', serverName: 'RenegadeHQ' };
      renderChat();
      saveState();
      modalBg.classList.add('hidden');
      startSync();
      toast('Disconnected — Local Mode');
    });
    document.getElementById('m-connect-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name=document.getElementById('join-name').value.trim();
      if (!name || isBlockedByAutoMod(name)) return toast('Choose a different display name');
      const parsed = parseInvite(document.getElementById('m-invite-code').value);
      if (!parsed) return toast('Invalid RHQ1:... invite code');
      try { await window.HQSync.probe(parsed.u,parsed.k,parsed.t); } catch {return toast('Check invite and network connection');}
      if(state.lastServer!==parsed.u){
        state.messages={general:[]}; activeChannel='general'; renderChat();
      }
      state.lastServer=parsed.u;
      state.name=name;
      document.getElementById('m-prof-name').value=name;
      document.getElementById('m-invite-code').value='';
      state.cloud = { url: parsed.u, key: parsed.k, t:parsed.t, serverName: parsed.s || 'RenegadeHQ' };
      saveState();
      modalBg.classList.add('hidden');
      startSync();
      document.querySelector('[data-view="chat"]').click();
      toast(`Connected to ${state.cloud.serverName}!`);
    });

    renderChannels();
    renderChat();
    renderRef();
    renderTodos();
    startSync();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
