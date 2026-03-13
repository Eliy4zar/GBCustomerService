(function() {
  'use strict';

  // Prevent double-loading
  if (window.__gbChatWidgetLoaded) return;
  window.__gbChatWidgetLoaded = true;

  var WIDGET_ORIGIN = (function() {
    var s = document.currentScript;
    if (s && s.src) {
      return new URL(s.src).origin;
    }
    return 'http://10.88.0.69:3000';
  })();
  var CHAT_API = WIDGET_ORIGIN + '/api/chat';
  var UPLOAD_API = WIDGET_ORIGIN + '/api/upload';
  var LOGO_URL = WIDGET_ORIGIN + '/goldbell-logo.png';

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
  var pendingFile = null;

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
      background:#1A1A1A; border:none; cursor:pointer;\
      box-shadow:0 4px 12px rgba(0,0,0,0.25);\
      display:flex; align-items:center; justify-content:center;\
      transition:transform 0.2s, box-shadow 0.2s;\
      z-index:2147483647;\
    }\
    .gb-btn:hover { transform:scale(1.08); box-shadow:0 6px 20px rgba(0,0,0,0.3); }\
    .gb-btn svg { width:28px; height:28px; fill:#FCB900; }\
    .gb-btn.pulse { animation:gb-pulse 2s ease-in-out 3; }\
    @keyframes gb-pulse {\
      0%,100% { box-shadow:0 4px 12px rgba(0,0,0,0.25); }\
      50% { box-shadow:0 4px 12px rgba(252,185,0,0.6), 0 0 0 8px rgba(252,185,0,0.15); }\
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
      background:linear-gradient(135deg, #1A1A1A 0%, #111111 100%);\
      color:#fff; padding:14px 16px;\
      display:flex; align-items:center; justify-content:space-between;\
      flex-shrink:0;\
    }\
    .gb-header-logo { height:28px; margin-right:10px; }\
    .gb-header-info { display:flex; flex-direction:column; }\
    .gb-header-left { display:flex; align-items:center; }\
    .gb-header-title { font-size:15px; font-weight:600; color:#FCB900; }\
    .gb-header-sub { font-size:11px; opacity:0.7; margin-top:2px; color:#D4A017; }\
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
      background:#1A1A1A; color:#fff;\
      border-bottom-right-radius:4px;\
    }\
    .gb-msg.bot .gb-bubble {\
      background:#fff; color:#1a1a1a;\
      border:1px solid #e5e7eb;\
      border-bottom-left-radius:4px;\
    }\
    .gb-suggestions { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }\
    .gb-chip {\
      background:#FFF9E6; color:#1A1A1A; border:1px solid #FCB900;\
      padding:5px 12px; border-radius:16px; font-size:12px;\
      cursor:pointer; transition:background 0.15s;\
    }\
    .gb-chip:hover { background:#FCB900; }\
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
      display:flex; flex-direction:column; gap:8px; background:#fff; flex-shrink:0;\
    }\
    .gb-input-row {\
      display:flex; gap:8px; align-items:center;\
    }\
    .gb-attach {\
      width:40px; height:40px; border-radius:50%;\
      background:transparent; border:1px solid #d1d5db;\
      cursor:pointer; display:flex; align-items:center; justify-content:center;\
      transition:all 0.15s; flex-shrink:0; color:#6b7280;\
    }\
    .gb-attach:hover { border-color:#FCB900; background:#FFF9E6; }\
    .gb-attach:disabled { opacity:0.5; cursor:not-allowed; }\
    .gb-attach svg { width:18px; height:18px; }\
    .gb-file-preview {\
      display:none; align-items:center; gap:8px;\
      padding:6px 10px; background:#FFF9E6; border:1px solid #FCB900;\
      border-radius:8px; font-size:12px;\
    }\
    .gb-file-preview.visible { display:flex; }\
    .gb-file-preview img { width:28px; height:28px; object-fit:cover; border-radius:4px; }\
    .gb-file-preview .gb-fp-name { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#1A1A1A; }\
    .gb-file-preview .gb-fp-remove {\
      background:none; border:none; cursor:pointer; color:#9ca3af; font-size:16px;\
      padding:0 2px; line-height:1;\
    }\
    .gb-file-preview .gb-fp-remove:hover { color:#ef4444; }\
    .gb-attachment-badge {\
      display:inline-flex; align-items:center; gap:3px;\
      padding:2px 6px; background:rgba(252,185,0,0.2);\
      border-radius:4px; font-size:11px; margin-top:4px;\
    }\
    .gb-input {\
      flex:1; border:1px solid #d1d5db; border-radius:24px;\
      padding:10px 16px; font-size:13px; outline:none;\
      font-family:inherit; resize:none;\
      transition:border-color 0.15s;\
    }\
    .gb-input:focus { border-color:#FCB900; }\
    .gb-send {\
      width:40px; height:40px; border-radius:50%;\
      background:#FCB900; border:none; cursor:pointer;\
      display:flex; align-items:center; justify-content:center;\
      transition:background 0.15s; flex-shrink:0;\
    }\
    .gb-send:hover { background:#E0A500; }\
    .gb-send:disabled { background:#FDE68A; cursor:not-allowed; }\
    .gb-send svg { width:18px; height:18px; fill:#1A1A1A; }\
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
      <div class="gb-header-left">\
        <img class="gb-header-logo" src="' + LOGO_URL + '" alt="Goldbell" />\
        <div class="gb-header-info">\
          <div class="gb-header-title">AI Assistant</div>\
          <div class="gb-header-sub">Maximo Service Bot</div>\
        </div>\
      </div>\
      <button class="gb-close">&times;</button>\
    </div>\
    <div class="gb-messages"></div>\
    <div class="gb-input-area">\
      <div class="gb-file-preview">\
        <span class="gb-fp-icon"></span>\
        <span class="gb-fp-name"></span>\
        <button class="gb-fp-remove">&times;</button>\
      </div>\
      <div class="gb-input-row">\
        <input type="file" class="gb-file-input" style="display:none" accept="image/jpeg,image/png,image/webp,application/pdf,.xlsx,.xls,.csv" />\
        <button class="gb-attach" title="Attach file"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg></button>\
        <input class="gb-input" type="text" placeholder="Ask about vehicles, work orders, parts..." />\
        <button class="gb-send"><svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg></button>\
      </div>\
    </div>\
  ';
  container.appendChild(panel);
  shadow.appendChild(container);

  // Element references
  var closeBtn = panel.querySelector('.gb-close');
  var msgArea = panel.querySelector('.gb-messages');
  var input = panel.querySelector('.gb-input');
  var sendBtn = panel.querySelector('.gb-send');
  var attachBtn = panel.querySelector('.gb-attach');
  var fileInput = panel.querySelector('.gb-file-input');
  var filePreview = panel.querySelector('.gb-file-preview');
  var fpName = panel.querySelector('.gb-fp-name');
  var fpIcon = panel.querySelector('.gb-fp-icon');
  var fpRemove = panel.querySelector('.gb-fp-remove');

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
      if (msg.attachment) {
        var badge = document.createElement('div');
        badge.className = 'gb-attachment-badge';
        badge.textContent = '\uD83D\uDCCE ' + msg.attachment.filename;
        bubble.appendChild(badge);
      }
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

  function clearPendingFile() {
    pendingFile = null;
    filePreview.classList.remove('visible');
    fpName.textContent = '';
    fpIcon.innerHTML = '';
  }

  function showFilePreview(file) {
    fpName.textContent = file.filename;
    if (file.hasImage) {
      fpIcon.innerHTML = '<img src="' + WIDGET_ORIGIN + file.url + '" alt="" style="width:28px;height:28px;object-fit:cover;border-radius:4px;" />';
    } else {
      fpIcon.textContent = '\uD83D\uDCC4';
    }
    filePreview.classList.add('visible');
  }

  function uploadFile(file) {
    var formData = new FormData();
    formData.append('file', file);
    attachBtn.disabled = true;
    input.placeholder = 'Uploading file...';

    fetch(UPLOAD_API, { method: 'POST', body: formData })
    .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
    .then(function(result) {
      if (!result.ok) {
        messages.push({ role: 'bot', content: 'File upload failed: ' + result.data.error });
        saveMessages(messages);
        renderMessages();
        return;
      }
      pendingFile = result.data.file;
      showFilePreview(pendingFile);
    })
    .catch(function() {
      messages.push({ role: 'bot', content: 'File upload failed. Please try again.' });
      saveMessages(messages);
      renderMessages();
    })
    .finally(function() {
      attachBtn.disabled = false;
      input.placeholder = 'Ask about vehicles, work orders, parts...';
      fileInput.value = '';
    });
  }

  function sendMessage(text) {
    if (!text || !text.trim() || isLoading) return;
    text = text.trim();

    // Capture and clear pending file
    var currentFile = pendingFile;
    clearPendingFile();

    // Add user message
    var userMsg = { role: 'user', content: text };
    if (currentFile) userMsg.attachment = { filename: currentFile.filename, type: currentFile.type };
    messages.push(userMsg);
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
    if (currentFile) body.attachedFile = currentFile;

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

  attachBtn.addEventListener('click', function() {
    if (!isLoading) fileInput.click();
  });

  fileInput.addEventListener('change', function() {
    var file = fileInput.files && fileInput.files[0];
    if (file) uploadFile(file);
  });

  fpRemove.addEventListener('click', function() {
    clearPendingFile();
  });

  // Initial render if panel is open
  renderMessages();

})();
