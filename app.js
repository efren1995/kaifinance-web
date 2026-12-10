(() => {
  const STORAGE_KEY = "kaifinance_web_state_v1";
  const DEFAULT_CONTACTS = [
    { id: "c-1", name: "Dispatch Vault #1", handle: "@vault1", note: "Ready" },
    { id: "c-2", name: "Escrow Desk", handle: "@escrow", note: "Verified" },
    { id: "c-3", name: "Field Agent 09", handle: "@agent09", note: "Standby" },
    { id: "c-4", name: "Treasury Ops", handle: "@treasury", note: "Ready" }
  ];

  let state = loadState();
  let mediaRecorder = null;
  let audioChunks = [];
  let isTransmitting = false;
  let txStart = 0;
  let timerId = null;

  const balanceEl = document.getElementById("balance-display");
  const channelEl = document.getElementById("active-channel");
  const listEl = document.getElementById("contact-list");
  const logEl = document.getElementById("activity-log");
  const consoleEl = document.getElementById("ptt-console");
  const statusEl = document.getElementById("ptt-status");
  const timerEl = document.getElementById("ptt-timer");
  const pttBtn = document.getElementById("ptt-btn");

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && Array.isArray(saved.contacts)) return saved;
    } catch (_) {}
    return {
      balance: 1250.0,
      selectedId: DEFAULT_CONTACTS[0].id,
      contacts: DEFAULT_CONTACTS,
      logs: [{ kind: "ptt", text: "KaiFinance Web ready. Select a contact and hold PTT." }]
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function getSelectedContact() {
    return state.contacts.find((c) => c.id === state.selectedId) || state.contacts[0];
  }

  function addLog(kind, text) {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    state.logs.unshift({ kind, text: `[${time}] ${text}` });
    state.logs = state.logs.slice(0, 30);
    saveState();
    renderLogs();
  }

  function renderVault() {
    balanceEl.textContent = `$${Number(state.balance).toFixed(2)}`;
    const active = getSelectedContact();
    channelEl.textContent = active
      ? `Active Channel: ${active.name} (${active.handle}) — ${active.note}`
      : "Active Channel: None";
  }

  function renderContacts() {
    listEl.innerHTML = "";
    const active = getSelectedContact();
    state.contacts.forEach((c) => {
      const li = document.createElement("li");
      li.className = "contact-row" + (active && c.id === active.id ? " active" : "");
      li.innerHTML = `
        <div>
          <div class="contact-name">${escapeHtml(c.name)}</div>
          <div class="contact-meta">${escapeHtml(c.handle)}</div>
        </div>
        <span class="contact-tag">${escapeHtml(c.note)}</span>
      `;
      li.addEventListener("click", () => {
        state.selectedId = c.id;
        saveState();
        renderVault();
        renderContacts();
      });
      listEl.appendChild(li);
    });
  }

  function renderLogs() {
    logEl.innerHTML = "";
    state.logs.forEach((entry) => {
      const div = document.createElement("div");
      div.className = `log-entry ${entry.kind}`;
      div.textContent = entry.text;
      logEl.appendChild(div);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function sendTransfer(amount) {
    const target = getSelectedContact();
    if (!target) return;
    if (state.balance < amount) {
      addLog("tx", `Insufficient balance for $${amount.toFixed(2)} transfer.`);
      return;
    }
    state.balance -= amount;
    target.note = `Paid $${amount} (${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
    saveState();
    renderVault();
    renderContacts();
    beep(988, 90);
    addLog("tx", `Sent $${amount.toFixed(2)} to ${target.name} (${target.handle}).`);
  }

  function addMockContact() {
    const name = prompt("Contact name:");
    if (!name || !name.trim()) return;
    const handle = (prompt("Handle or ID (e.g. @node2):") || "@member").trim();
    const newContact = {
      id: "c-" + Date.now(),
      name: name.trim(),
      handle,
      note: "Added"
    };
    state.contacts.push(newContact);
    state.selectedId = newContact.id;
    saveState();
    renderVault();
    renderContacts();
    addLog("ptt", `Saved contact ${newContact.name} (${newContact.handle}) to local store.`);
  }

  async function startPTT() {
    if (isTransmitting) return;
    const target = getSelectedContact();
    if (!target) return;

    isTransmitting = true;
    audioChunks = [];
    consoleEl.className = "ptt-console tx";
    statusEl.textContent = `TRANSMITTING TO ${target.name.toUpperCase()}...`;
    txStart = Date.now();
    timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - txStart) / 1000);
      timerEl.textContent = `00:${String(sec).padStart(2, "0")}`;
    }, 250);
    beep(660, 70);

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunks.push(e.data);
        };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
          const url = URL.createObjectURL(blob);
          addLog("ptt", `Voice burst sent to ${target.name} (${Math.round(blob.size / 1024)} KB audio).`);
          pttBtn.dataset.lastAudio = url;
        };
        mediaRecorder.start();
      } catch (_) {
        pttBtn.dataset.simOnly = "1";
      }
    } else {
      pttBtn.dataset.simOnly = "1";
    }
  }

  function stopPTT() {
    if (!isTransmitting) return;
    isTransmitting = false;
    clearInterval(timerId);
    timerEl.textContent = "00:00";
    consoleEl.className = "ptt-console idle";
    statusEl.textContent = "HOLD PTT BUTTON OR [SPACE] TO TRANSMIT";
    beep(440, 70);

    const target = getSelectedContact();
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    } else if (target) {
      addLog("ptt", `Simulated PTT burst sent to ${target.name} (${target.handle}).`);
    }
  }

  function simulateIncomingPTT() {
    const sender = getSelectedContact() || DEFAULT_CONTACTS[0];
    consoleEl.className = "ptt-console rx";
    statusEl.textContent = `INCOMING PTT FROM ${sender.name.toUpperCase()}`;
    beep(784, 90);
    addLog("ptt", `Received voice dispatch from ${sender.name} (${sender.handle}).`);
    setTimeout(() => {
      if (!isTransmitting) {
        consoleEl.className = "ptt-console idle";
        statusEl.textContent = "HOLD PTT BUTTON OR [SPACE] TO TRANSMIT";
      }
    }, 1500);
  }

  function beep(freq, ms) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      osc.frequency.value = freq;
      osc.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, ms);
    } catch (_) {}
  }

  pttBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); startPTT(); });
  window.addEventListener("pointerup", () => stopPTT());
  window.addEventListener("keydown", (e) => {
    if ((e.code === "Space" || e.key === "Enter") && !e.repeat && document.activeElement.tagName !== "BUTTON") {
      e.preventDefault();
      startPTT();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.key === "Enter") {
      stopPTT();
    }
  });

  document.getElementById("btn-send-10").addEventListener("click", () => sendTransfer(10));
  document.getElementById("btn-add-contact").addEventListener("click", addMockContact);
  document.getElementById("btn-sim-rx").addEventListener("click", simulateIncomingPTT);
  document.getElementById("btn-reset-demo").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    state = loadState();
    renderVault();
    renderContacts();
    renderLogs();
  });

  renderVault();
  renderContacts();
  renderLogs();
})();
