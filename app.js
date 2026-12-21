const API_BASE = "https://roena-app.onrender.com";

const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
}

const tgUser = tg?.initDataUnsafe?.user || { id: 0, username: "", first_name: "Гость" };
const myId = Number(tgUser.id || 0);
const params = new URLSearchParams(window.location.search);
const rawStart = params.get("tgWebAppStartParam") || tg?.initDataUnsafe?.start_param || "home";
const inviteCode = rawStart.startsWith("inv_") ? rawStart.slice(4) : "";

let screen = rawStart === "wishlist" ? "wishlist" : (rawStart === "notes" ? "notes" : "home");
let state = {
  notes: [],
  boards: [{ id: "general", name: "Общее" }],
  folders: [],
  wishlist: [],
  people: [],
  latest_invite_url: ""
};
let activeBoardId = "general";
let expandedNotes = {};
let activeOwnerId = myId || "mine";
let activeFolderId = "all";
let hideClaimed = false;
let lastSyncError = "";
let copiedInvite = false;

function esc(v) {
  return String(v || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function openPhotoModal(src) {
  document.getElementById("photo-modal-img").src = src;
  document.getElementById("photo-modal").style.display = "flex";
}

function closePhotoModal() {
  document.getElementById("photo-modal").style.display = "none";
}

function authHeaders() {
  const h = {
    "Content-Type": "application/json",
    "X-User-Id": String(myId),
    "X-Username": String(tgUser.username || "")
  };
  if (inviteCode) h["X-Invite-Code"] = inviteCode;
  return h;
}

function normalizeState(data) {
  const people = Array.isArray(data.people) ? data.people : [];
  if (myId && !people.some((p) => Number(p.id) === myId)) {
    people.unshift({ id: myId, name: tgUser.first_name || "Мой вишлист", is_me: true });
  }
  return {
    notes: data.notes || [],
    boards: (data.boards && data.boards.length) ? data.boards : [{ id: "general", name: "Общее" }],
    folders: data.folders || [],
    wishlist: data.wishlist || [],
    people,
    latest_invite_url: data.latest_invite_url || ""
  };
}

async function fetchState() {
  const res = await fetch(`${API_BASE}/api/state`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state = normalizeState(await res.json());
  if (activeOwnerId === "mine" && myId) activeOwnerId = myId;
  lastSyncError = "";
}

async function sendAction(action, payload = {}) {
  try {
    const res = await fetch(`${API_BASE}/api/action`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        action,
        payload,
        user_id: myId,
        username: tgUser.username || "",
        first_name: tgUser.first_name || "Пользователь"
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state = normalizeState(await res.json());
    if (activeOwnerId === "mine" && myId) activeOwnerId = myId;
    lastSyncError = "";
    render();
  } catch (e) {
    lastSyncError = `Не удалось сохранить (${e.message})`;
    render();
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function go(next) {
  screen = next;
  render();
  fetchState()
    .then(() => render())
    .catch((e) => {
      lastSyncError = `Не удалось загрузить data.json через API (${e.message}). Проверь API_BASE и доступ.`;
      render();
    });
}

function toggleNoteExpand(noteId) {
  expandedNotes[noteId] = !expandedNotes[noteId];
  render();
}

function createBoard() {
  const input = document.getElementById("boardName");
  const name = (input?.value || "").trim();
  if (!name) return;
  input.value = "";
  sendAction("add_board", { name });
}

function addSubtask(noteId) {
  const input = document.getElementById(`subInput_${noteId}`);
  const text = (input?.value || "").trim();
  if (!text) return;
  expandedNotes[noteId] = true;
  sendAction("add_subtask", { note_id: noteId, text });
}

function invitePerson() {
  const input = document.getElementById("inviteTarget");
  const target = (input?.value || "").trim();
  if (!target) return;
  input.value = "";
  sendAction("invite_user", { target });
}

async function copyInviteLink() {
  const link = state.latest_invite_url || "";
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link);
    copiedInvite = true;
    render();
    setTimeout(() => {
      copiedInvite = false;
      render();
    }, 1800);
  } catch (_) {
    if (tg?.showAlert) tg.showAlert(link);
  }
}

function errorBannerHtml() {
  if (!lastSyncError) return "";
  return `
    <div class="card" style="border-color:var(--danger);">
      <div class="wish-desc" style="color:var(--danger);">${esc(lastSyncError)}</div>
    </div>
  `;
}

function render() {
  const root = document.getElementById("app");

  if (screen === "home") {
    root.innerHTML = `
      <div class="topbar"><div class="screen-title">Наше пространство</div></div>
      ${errorBannerHtml()}
      <div class="hub-grid">
        <button class="hub-card" onclick="go('notes')">
          <div class="icon">✎</div>
          <div class="h-title">Заметки</div>
          <div class="h-sub">Доски, описания, подпункты и общий чек-лист</div>
        </button>
        <button class="hub-card" onclick="go('wishlist')">
          <div class="icon">❖</div>
          <div class="h-title">Вишлисты</div>
          <div class="h-sub">Отдельные списки людей, лайки и бронь сюрпризом</div>
        </button>
      </div>
    `;
    return;
  }

  if (screen === "notes") {
    const boards = (state.boards && state.boards.length)
      ? state.boards
      : [{ id: "general", name: "Общее" }];
    if (!boards.some((b) => String(b.id) === String(activeBoardId))) {
      activeBoardId = boards[0].id;
    }

    const notesInBoard = (state.notes || []).filter(
      (n) => String(n.board_id || "general") === String(activeBoardId)
    );

    root.innerHTML = `
      <div class="topbar">
        <button class="back-btn" onclick="go('home')">←</button>
        <div class="screen-title">Заметки</div>
      </div>

      ${errorBannerHtml()}

      <div class="chips">
        ${boards.map((b) => `
          <button class="chip ${String(b.id) === String(activeBoardId) ? "active" : ""}" onclick="activeBoardId='${esc(b.id)}';render()">${esc(b.name)}</button>
        `).join("")}
      </div>

      <div class="card" style="display:flex;gap:8px;align-items:center;">
        <input id="boardName" placeholder="Новая доска (НГ, ДР, Поездка...)" style="margin:0;" onkeydown="if(event.key==='Enter')createBoard()" />
        <button class="btn secondary" style="width:auto;padding:10px 14px;white-space:nowrap;" onclick="createBoard()">+ Доска</button>
        ${activeBoardId !== "general"
          ? `<button class="pill-btn danger" style="padding:10px;" onclick="sendAction('delete_board',{id:'${esc(activeBoardId)}'})">Удалить</button>`
          : ""}
      </div>

      <div class="card">
        <input id="noteInput" placeholder="Новый пункт..." onkeydown="if(event.key==='Enter')addNote()" />
        <textarea id="noteDesc" rows="2" placeholder="Описание к пункту (необязательно)..."></textarea>
        <button class="btn" onclick="addNote()">Добавить</button>
      </div>

      <div class="note-pad">
        ${notesInBoard.length ? notesInBoard.map((n) => {
          const subs = n.subtasks || [];
          const isOpen = !!expandedNotes[n.id];
          return `
            <div class="note-row ${n.done ? "done" : ""}" style="flex-direction:column;align-items:stretch;gap:8px;">
              <div style="display:flex;align-items:flex-start;gap:10px;">
                <button class="check-circle ${n.done ? "done" : ""}" onclick="sendAction('toggle_note',{id:'${esc(n.id)}'})">${n.done ? "✓" : ""}</button>
                <div style="flex:1;min-width:0;">
                  <div class="note-text">${esc(n.text)}</div>
                  ${n.description ? `<div class="wish-desc" style="margin-top:4px;">${esc(n.description)}</div>` : ""}
                </div>
                <button class="pill-btn" onclick="toggleNoteExpand('${esc(n.id)}')">${isOpen ? "Скрыть" : `Подпункты (${subs.length})`}</button>
                <button class="del-x" onclick="sendAction('delete_note',{id:'${esc(n.id)}'})">✕</button>
              </div>

              ${isOpen ? `
                <div style="padding-left:32px;display:flex;flex-direction:column;gap:6px;">
                  ${subs.map((s) => `
                    <div style="display:flex;align-items:center;gap:8px;">
                      <button class="check-circle ${s.done ? "done" : ""}" style="width:18px;height:18px;font-size:10px;" onclick="sendAction('toggle_subtask',{note_id:'${esc(n.id)}',subtask_id:'${esc(s.id)}'})">${s.done ? "✓" : ""}</button>
                      <span class="note-text" style="font-size:13px;${s.done ? "text-decoration:line-through;color:var(--muted);" : ""}">${esc(s.text)}</span>
                      <button class="del-x" onclick="sendAction('delete_subtask',{note_id:'${esc(n.id)}',subtask_id:'${esc(s.id)}'})">✕</button>
                    </div>
                  `).join("")}
                  <div style="display:flex;gap:6px;margin-top:2px;">
                    <input id="subInput_${esc(n.id)}" placeholder="Новый подпункт..." style="margin:0;padding:8px 10px;font-size:12px;" onkeydown="if(event.key==='Enter')addSubtask('${esc(n.id)}')" />
                    <button class="btn secondary" style="width:auto;padding:0 12px;font-size:12px;" onclick="addSubtask('${esc(n.id)}')">+</button>
                  </div>
                </div>
              ` : ""}
            </div>
          `;
        }).join("") : `<div class="empty">В этой доске пока пусто</div>`}
      </div>
    `;
    return;
  }

  const people = state.people || [];
  if (myId && !people.some((p) => Number(p.id) === Number(activeOwnerId))) {
    activeOwnerId = myId;
  }
  const isViewingMine = myId !== 0 && Number(activeOwnerId) === myId;

  const folders = state.folders || [];
  const wishes = (state.wishlist || [])
    .filter((w) => {
      const ownerId = Number(w.owner_id);
      if (myId && ownerId !== Number(activeOwnerId)) return false;
      if (activeFolderId !== "all" && String(w.folder_id || "general") !== String(activeFolderId)) return false;
      if (ownerId !== myId && hideClaimed && w.is_claimed && !w.claimed_by_me) return false;
      return true;
    })
    .sort((a, b) => Number(!!b.liked_by_me) - Number(!!a.liked_by_me));

  root.innerHTML = `
    <div class="topbar">
      <button class="back-btn" onclick="go('home')">←</button>
      <div class="screen-title">Вишлисты</div>
    </div>

    ${errorBannerHtml()}

    <div class="chips">
      ${people.map((p) => `
        <button class="chip ${Number(p.id) === Number(activeOwnerId) ? "active" : ""}" onclick="activeOwnerId=${Number(p.id)};activeFolderId='all';render()">
          ${p.is_me ? "Мой вишлист" : esc(p.name)}
        </button>
      `).join("")}
    </div>

    <div class="chips">
      <button class="chip ${activeFolderId === "all" ? "active" : ""}" onclick="activeFolderId='all';render()">Все папки</button>
      ${folders.map((f) => `
        <button class="chip ${String(activeFolderId) === String(f.id) ? "active" : ""}" onclick="activeFolderId='${esc(f.id)}';render()">${esc(f.name)}</button>
      `).join("")}
      ${!isViewingMine ? `
        <button class="chip ${hideClaimed ? "active" : ""}" onclick="hideClaimed=!hideClaimed;render()">Скрыть занятые</button>
      ` : ""}
    </div>

    ${isViewingMine ? `
      <div class="card" style="display:flex;gap:8px;">
        <input id="folderName" placeholder="Новая папка (НГ, ДР, Бижутерия...)" style="margin:0;" />
        <button class="btn secondary" style="width:auto;padding:0 14px;" onclick="createFolder()">+ Папка</button>
      </div>

      <div class="card">
        <input id="wTitle" placeholder="Название подарка *" />
        <div class="row2">
          <input id="wPrice" placeholder="Цена (например, 3 500 ₽)" />
          <select id="wFolder">
            <option value="general">Общее</option>
            ${folders.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("")}
          </select>
        </div>
        <input id="wUrl" placeholder="Ссылка на товар" />
        <input id="wImgUrl" placeholder="Ссылка на картинку (или выбери файл ниже)" />
        <input id="wImgFile" type="file" accept="image/*" />
        <textarea id="wDesc" rows="2" placeholder="Краткое описание..."></textarea>
        <button class="btn" onclick="addWish()">Добавить в мой вишлист</button>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;gap:8px;">
          <input id="inviteTarget" placeholder="Или добавить по @username / ID..." style="margin:0;" onkeydown="if(event.key==='Enter')invitePerson()" />
          <button class="btn secondary" style="width:auto;padding:0 14px;" onclick="invitePerson()">Добавить</button>
        </div>
        <button class="btn secondary" onclick="sendAction('create_invite', {})">Создать ссылку-приглашение</button>
        ${state.latest_invite_url ? `
          <div class="wish-desc" style="word-break:break-all;">${esc(state.latest_invite_url)}</div>
          <button class="pill-btn" onclick="copyInviteLink()">${copiedInvite ? "Скопировано ✓" : "Скопировать ссылку"}</button>
        ` : ""}
      </div>
    ` : `
      <div class="card">
        <div class="wish-desc">Просмотр чужого вишлиста. Добавлять подарки сюда нельзя — можно только лайкнуть или забронировать сюрпризом.</div>
      </div>
    `}

    ${wishes.length ? wishes.map((w) => {
      const isMine = Number(w.owner_id) === myId && myId !== 0;
      return `
        <div class="wish-card">
          ${w.image_url
            ? `<img class="wish-thumb" src="${esc(w.image_url)}" alt="" onclick="openPhotoModal('${esc(w.image_url)}')" />`
            : `<div class="wish-thumb">Нет фото</div>`}
          <div class="wish-body">
            <div class="wish-title">${esc(w.title)}</div>
            ${w.price ? `<div class="wish-price">${esc(w.price)}</div>` : ""}
            ${w.description ? `<div class="wish-desc">${esc(w.description)}</div>` : ""}
            <div class="wish-actions">
              <button class="pill-btn ${w.liked_by_me ? "claimed" : ""}" onclick="sendAction('toggle_like',{id:'${esc(w.id)}'})">
                ${w.liked_by_me ? "♥ Хочу купить" : "♡ Хочу купить"}
              </button>
              ${w.url ? `<a class="pill-btn" href="${esc(w.url)}" target="_blank" rel="noopener">Открыть ↗</a>` : ""}
              ${!isMine ? `
                <button class="pill-btn ${w.claimed_by_me ? "claimed" : ""}" onclick="sendAction('toggle_claim',{id:'${esc(w.id)}'})">
                  ${w.claimed_by_me ? "Забронировано мной" : (w.is_claimed ? "Уже занято" : "Забронировать")}
                </button>
              ` : ""}
              ${isMine ? `<button class="pill-btn danger" onclick="sendAction('delete_wish',{id:'${esc(w.id)}'})">Удалить</button>` : ""}
            </div>
          </div>
        </div>
      `;
    }).join("") : `<div class="empty">Здесь пока пусто</div>`}
  `;
}

function addNote() {
  const input = document.getElementById("noteInput");
  const descInput = document.getElementById("noteDesc");
  const text = (input?.value || "").trim();
  if (!text) return;
  const description = (descInput?.value || "").trim();
  sendAction("add_note", { text, description, board_id: activeBoardId });
}

function createFolder() {
  const input = document.getElementById("folderName");
  const name = (input?.value || "").trim();
  if (!name) return;
  sendAction("add_folder", { name });
}

async function addWish() {
  const title = (document.getElementById("wTitle")?.value || "").trim();
  if (!title) return;

  let imageBase64 = "";
  const file = document.getElementById("wImgFile")?.files?.[0];
  if (file) {
    imageBase64 = await fileToBase64(file);
  }

  await sendAction("add_wish", {
    title,
    price: (document.getElementById("wPrice")?.value || "").trim(),
    folder_id: document.getElementById("wFolder")?.value || "general",
    url: (document.getElementById("wUrl")?.value || "").trim(),
    image_url: (document.getElementById("wImgUrl")?.value || "").trim(),
    image_base64: imageBase64,
    description: (document.getElementById("wDesc")?.value || "").trim()
  });
}

go(screen);
