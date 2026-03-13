(function() {
  'use strict';

  // Prevent double-loading
  if (window.__gbChatWidgetLoaded) return;
  window.__gbChatWidgetLoaded = true;

  var CHAT_API = (function() {
    var s = document.currentScript;
    if (s && s.src) {
      var url = new URL(s.src);
      return url.origin + '/api/chat';
    }
    return 'http://10.88.0.69:3000/api/chat';
  })();

  // Session persistence
  var STORAGE_KEY = 'gb-chat-messages';
  function loadMessages() {
    try {
      var data = sessionStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch(e) { return []; }
  }
  function saveMessages(msgs) {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(msgs)); } catch(e) {}
  }

  var messages = loadMessages();
  var isOpen = false;
  var isLoading = false;

  // Create widget container with Shadow DOM for style isolation
  var host = document.createElement('div');
  host.id = 'gb-chat-widget-host';
  host.style.cssText = 'position:fixed;bottom:0;right:0;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
  document.body.appendChild(host);

  var shadow = host.attachShadow({ mode: 'open' });

  // Inject styles into shadow DOM
  var style = document.createElement('style');
  style.textContent = '\
    * { margin:0; padding:0; box-sizing:border-box; }\
    .gb-btn {\
      position:fixed; bottom:24px; right:24px;\
      width:56px; height:56px; border-radius:50%;\
      background:#0057A8; border:none; cursor:pointer;\
      box-shadow:0 4px 12px rgba(0,0,0,0.25);\
      display:flex; align-items:center; justify-content:center;\
      transition:transform 0.2s, box-shadow 0.2s;\
      z-index:2147483647;\
    }\
    .gb-btn:hover { transform:scale(1.08); box-shadow:0 6px 20px rgba(0,0,0,0.3); }\
    .gb-btn svg { width:28px; height:28px; fill:#fff; }\
    .gb-btn.pulse { animation:gb-pulse 2s ease-in-out 3; }\
    @keyframes gb-pulse {\
      0%,100% { box-shadow:0 4px 12px rgba(0,0,0,0.25); }\
      50% { box-shadow:0 4px 12px rgba(0,87,168,0.6), 0 0 0 8px rgba(0,87,168,0.15); }\
    }\
    .gb-panel {\
      position:fixed; bottom:24px; right:24px;\
      width:400px; height:550px;\
      background:#fff; border-radius:16px;\
      box-shadow:0 8px 32px rgba(0,0,0,0.2);\
      display:flex; flex-direction:column;\
      overflow:hidden; z-index:2147483647;\
      opacity:0; transform:translateY(20px) scale(0.95);\
      transition:opacity 0.25s ease, transform 0.25s ease;\
      pointer-events:none;\
    }\
    .gb-panel.open { opacity:1; transform:translateY(0) scale(1); pointer-events:auto; }\
    .gb-header {\
      background:linear-gradient(135deg, #0057A8 0%, #003D7A 100%);\
      color:#fff; padding:14px 16px;\
      display:flex; align-items:center; justify-content:space-between;\
      flex-shrink:0;\
    }\
    .gb-header-title { font-size:15px; font-weight:600; }\
    .gb-header-sub { font-size:11px; opacity:0.8; margin-top:2px; }\
    .gb-close {\
      background:rgba(255,255,255,0.15); border:none; color:#fff;\
      width:32px; height:32px; border-radius:50%; cursor:pointer;\
      display:flex; align-items:center; justify-content:center;\
      font-size:18px; transition:background 0.15s;\
    }\
    .gb-close:hover { background:rgba(255,255,255,0.3); }\
    .gb-messages {\
      flex:1; overflow-y:auto; padding:16px;\
      background:#f7f8fa;\
    }\
    .gb-messages::-webkit-scrollbar { width:5px; }\
    .gb-messages::-webkit-scrollbar-thumb { background:#ccc; border-radius:3px; }\
    .gb-msg { margin-bottom:12px; display:flex; }\
    .gb-msg.user { justify-content:flex-end; }\
    .gb-msg.bot { justify-content:flex-start; }\
    .gb-bubble {\
      max-width:82%; padding:10px 14px;\
      border-radius:16px; font-size:13px;\
      line-height:1.5; word-wrap:break-word;\
      white-space:pre-wrap;\
    }\
    .gb-msg.user .gb-bubble {\
      background:#0057A8; color:#fff;\
      border-bottom-right-radius:4px;\
    }\
    .gb-msg.bot .gb-bubble {\
      background:#fff; color:#1a1a1a;\
      border:1px solid #e5e7eb;\
      border-bottom-left-radius:4px;\
    }\
    .gb-suggestions { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }\
    .gb-chip {\
      background:#EBF3FC; color:#0057A8; border:1px solid #B8D4F0;\
      padding:5px 12px; border-radius:16px; font-size:12px;\
      cursor:pointer; transition:background 0.15s;\
    }\
    .gb-chip:hover { background:#D6E8F9; }\
    .gb-typing { display:flex; align-items:center; gap:4px; padding:10px 14px; }\
    .gb-typing span {\
      width:7px; height:7px; background:#999; border-radius:50%;\
      animation:gb-bounce 1.4s infinite;\
    }\
    .gb-typing span:nth-child(2) { animation-delay:0.2s; }\
    .gb-typing span:nth-child(3) { animation-delay:0.4s; }\
    @keyframes gb-bounce {\
      0%,60%,100% { transform:translateY(0); }\
      30% { transform:translateY(-6px); }\
    }\
    .gb-input-area {\
      padding:12px; border-top:1px solid #e5e7eb;\
      display:flex; gap:8px; background:#fff; flex-shrink:0;\
    }\
    .gb-input {\
      flex:1; border:1px solid #d1d5db; border-radius:24px;\
      padding:10px 16px; font-size:13px; outline:none;\
      font-family:inherit; resize:none;\
      transition:border-color 0.15s;\
    }\
    .gb-input:focus { border-color:#0057A8; }\
    .gb-send {\
      width:40px; height:40px; border-radius:50%;\
      background:#0057A8; border:none; cursor:pointer;\
      display:flex; align-items:center; justify-content:center;\
      transition:background 0.15s; flex-shrink:0;\
    }\
    .gb-send:hover { background:#004690; }\
    .gb-send:disabled { background:#a0c4e8; cursor:not-allowed; }\
    .gb-send svg { width:18px; height:18px; fill:#fff; }\
    .gb-welcome {\
      text-align:center; padding:24px 16px;\
      color:#666; font-size:13px; line-height:1.6;\
    }\
    .gb-welcome-icon { font-size:32px; margin-bottom:8px; }\
    @media (max-width:480px) {\
      .gb-panel { width:100vw; height:100vh; bottom:0; right:0; border-radius:0; }\
      .gb-btn { bottom:16px; right:16px; }\
    }\
  ';
  shadow.appendChild(style);

  // Build DOM
  var container = document.createElement('div');

  // Floating button
  var btn = document.createElement('button');
  btn.className = 'gb-btn pulse';
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>';
  btn.title = 'Goldbell AI Assistant';
  container.appendChild(btn);

  // Chat panel
  var panel = document.createElement('div');
  panel.className = 'gb-panel';
  panel.innerHTML = '\
    <div class="gb-header">\
      <div>\
        <div class="gb-header-title">Goldbell AI Assistant</div>\
        <div class="gb-header-sub">Maximo Service Bot</div>\
      </div>\
      <button class="gb-close">&times;</button>\
    </div>\
    <div class="gb-messages"></div>\
    <div class="gb-input-area">\
      <input class="gb-input" type="text" placeholder="Ask about vehicles, work orders, parts..." />\
      <button class="gb-send"><svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg></button>\
    </div>\
  ';
  container.appendChild(panel);
  shadow.appendChild(container);

  // Element references
  var closeBtn = panel.querySelector('.gb-close');
  var msgArea = panel.querySelector('.gb-messages');
  var input = panel.querySelector('.gb-input');
  var sendBtn = panel.querySelector('.gb-send');

  // Render messages
  function renderMessages() {
    msgArea.innerHTML = '';
    if (messages.length === 0) {
      msgArea.innerHTML = '<div class="gb-welcome">\
        <div class="gb-welcome-icon">&#x1F916;</div>\
        <div><strong>Hi there!</strong></div>\
        <div>I can help you with vehicle info, work orders, parts, billing, and more.</div>\
        <div style="margin-top:12px" class="gb-suggestions">\
          <span class="gb-chip" data-q="Show me overdue work orders">Overdue work orders</span>\
          <span class="gb-chip" data-q="What vehicles are due for service?">Service due</span>\
          <span class="gb-chip" data-q="Check parts availability">Parts check</span>\
        </div>\
      </div>';
      bindChips(msgArea);
      return;
    }
    messages.forEach(function(msg, i) {
      var div = document.createElement('div');
      div.className = 'gb-msg ' + msg.role;
      var bubble = document.createElement('div');
      bubble.className = 'gb-bubble';
      bubble.textContent = msg.content;
      div.appendChild(bubble);
      msgArea.appendChild(div);
      // Render suggestions after bot message
      if (msg.role === 'bot' && msg.suggestions && msg.suggestions.length > 0) {
        var sugDiv = document.createElement('div');
        sugDiv.className = 'gb-suggestions';
        sugDiv.style.marginBottom = '12px';
        msg.suggestions.forEach(function(s) {
          var chip = document.createElement('span');
          chip.className = 'gb-chip';
          chip.textContent = s;
          chip.setAttribute('data-q', s);
          sugDiv.appendChild(chip);
        });
        msgArea.appendChild(sugDiv);
        bindChips(sugDiv);
      }
    });
    scrollToBottom();
  }

  function scrollToBottom() {
    requestAnimationFrame(function() {
      msgArea.scrollTop = msgArea.scrollHeight;
    });
  }

  function bindChips(container) {
    var chips = container.querySelectorAll('.gb-chip');
    chips.forEach(function(chip) {
      chip.addEventListener('click', function() {
        var q = this.getAttribute('data-q');
        if (q) sendMessage(q);
      });
    });
  }

  function showTyping() {
    var div = document.createElement('div');
    div.className = 'gb-msg bot';
    div.id = 'gb-typing';
    div.innerHTML = '<div class="gb-bubble gb-typing"><span></span><span></span><span></span></div>';
    msgArea.appendChild(div);
    scrollToBottom();
  }

  function hideTyping() {
    var t = msgArea.querySelector('#gb-typing');
    if (t) t.remove();
  }

  function getMaximoContext() {
    return window.MAXIMO_CONTEXT || {};
  }

  function buildHistory() {
    return messages.map(function(m) {
      return { role: m.role === 'user' ? 'user' : 'assistant', content: m.content };
    });
  }

  function sendMessage(text) {
    if (!text || !text.trim() || isLoading) return;
    text = text.trim();

    // Add user message
    messages.push({ role: 'user', content: text });
    saveMessages(messages);
    renderMessages();
    input.value = '';
    isLoading = true;
    sendBtn.disabled = true;
    showTyping();

    var ctx = getMaximoContext();
    var body = {
      query: text,
      history: buildHistory().slice(0, -1) // exclude current message from history
    };
    if (ctx.username) body.maximoUser = ctx.username;
    if (ctx.app) body.maximoApp = ctx.app;

    fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    .then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function(data) {
      hideTyping();
      var botMsg = { role: 'bot', content: data.message || 'No response received.' };
      if (data.suggestions && data.suggestions.length > 0) {
        botMsg.suggestions = data.suggestions;
      }
      messages.push(botMsg);
      saveMessages(messages);
      renderMessages();
    })
    .catch(function(err) {
      hideTyping();
      messages.push({ role: 'bot', content: 'Sorry, I encountered an error. Please try again. (' + err.message + ')' });
      saveMessages(messages);
      renderMessages();
    })
    .finally(function() {
      isLoading = false;
      sendBtn.disabled = false;
      input.focus();
    });
  }

  // Event listeners
  btn.addEventListener('click', function() {
    isOpen = true;
    btn.style.display = 'none';
    btn.classList.remove('pulse');
    panel.classList.add('open');
    renderMessages();
    setTimeout(function() { input.focus(); }, 300);
  });

  closeBtn.addEventListener('click', function() {
    isOpen = false;
    panel.classList.remove('open');
    setTimeout(function() { btn.style.display = 'flex'; }, 250);
  });

  input.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input.value);
    }
  });

  sendBtn.addEventListener('click', function() {
    sendMessage(input.value);
  });

  // Initial render if panel is open
  renderMessages();

})();
