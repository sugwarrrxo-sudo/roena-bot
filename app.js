// Замени на URL твоего сервиса на Render
const API_BASE = "https://ТВОЙ-СЕРВИС.onrender.com";

const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
}

const tgUser = tg?.initDataUnsafe?.user || { id: 0, username: "", first_name: "Гость" };
const params = new URLSearchParams(window.location.search);
const startParam = params.get("tgWebAppStartParam") || tg?.initDataUnsafe?.start_param || "home";

let screen = startParam === "wishlist" ? "wishlist" : (startParam === "notes" ? "notes" : "home");
let state = { notes: [], folders: [], wishlist: [] };
let activeFolderId = "all";
let ownerFilter = "all";
let hideClaimed = false;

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
  return {
    "Content-Type": "application/json",
    "X-User-Id": String(tgUser.id || 0),
    "X-Username": String(tgUser.username || "")
  };
}

async function fetchState() {
  const res = await fetch(`${API_BASE}/api/state`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state = await res.json();
}

async function sendAction(action, payload = {}) {
  const res = await fetch(`${API_BASE}/api/action`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      action,
      payload,
      user_id: tgUser.id || 0,
      username: tgUser.username || "",
      first_name: tgUser.first_name || "Пользователь"
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state = await res.json();
  render();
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
  fetchState().then(render).catch((e) => {
    document.getElementById("app").innerHTML = `
      <div class="topbar">
        <button class="back-btn" onclick="go('home')">←</button>
        <div class="screen-title">Ошибка</div>
      </div>
      <div class="card"><div class="wish-desc">Не удалось загрузить data.json через API (${esc(e.message)}). Проверь API_BASE и доступ.</div></div>
    `;
  });
}

function render() {
  const root = document.getElementById("app");

  if (screen === "home") {
    root.innerHTML = `
      <div class="topbar"><div class="screen-title">Наше пространство</div></div>
      <div class="hub-grid">
        <button class="hub-card" onclick="go('notes')">
          <div class="icon">✎</div>
          <div class="h-title">Заметки</div>
          <div class="h-sub">Общий чек-лист на двоих в тёмном стиле</div>
        </button>
        <button class="hub-card" onclick="go('wishlist')">
          <div class="icon">❖</div>
          <div class="h-title">Вишлисты</div>
          <div class="h-sub">Папки, фото, цены и бронь сюрпризом</div>
        </button>
      </div>
    `;
    return;
  }

  if (screen === "notes") {
    root.innerHTML = `
      <div class="topbar">
        <button class="back-btn" onclick="go('home')">←</button>
        <div class="screen-title">Заметки</div>
      </div>
      <div class="card">
        <input id="noteInput" placeholder="Новый пункт..." onkeydown="if(event.key==='Enter')addNote()" />
        <button class="btn" onclick="addNote()">Добавить</button>
      </div>
      <div class="note-pad">
        ${(state.notes || []).length ? state.notes.map((n) => `
          <div class="note-row ${n.done ? "done" : ""}">
            <button class="check-circle ${n.done ? "done" : ""}" onclick="sendAction('toggle_note',{id:'${esc(n.id)}'})">${n.done ? "✓" : ""}</button>
            <div class="note-text">${esc(n.text)}</div>
            <button class="del-x" onclick="sendAction('delete_note',{id:'${esc(n.id)}'})">✕</button>
          </div>
        `).join("") : `<div class="empty">Пока пусто</div>`}
      </div>
    `;
    return;
  }

  const folders = state.folders || [];
  const wishes = (state.wishlist || []).filter((w) => {
    const isMine = Number(w.owner_id) === Number(tgUser.id);
    if (activeFolderId !== "all" && String(w.folder_id || "general") !== String(activeFolderId)) return false;
    if (ownerFilter === "mine" && !isMine) return false;
    if (ownerFilter === "partner" && isMine) return false;
    if (!isMine && hideClaimed && w.is_claimed && !w.claimed_by_me) return false;
    return true;
  });

  root.innerHTML = `
    <div class="topbar">
      <button class="back-btn" onclick="go('home')">←</button>
      <div class="screen-title">Вишлисты</div>
    </div>

    <div class="chips">
      <button class="chip ${activeFolderId === "all" ? "active" : ""}" onclick="activeFolderId='all';render()">Все папки</button>
      ${folders.map((f) => `
        <button class="chip ${String(activeFolderId) === String(f.id) ? "active" : ""}" onclick="activeFolderId='${esc(f.id)}';render()">${esc(f.name)}</button>
      `).join("")}
    </div>

    <div class="card" style="display:flex;gap:8px;">
      <input id="folderName" placeholder="Новая папка (НГ, ДР, Бижутерия...)" style="margin:0;" />
      <button class="btn secondary" style="width:auto;padding:0 14px;" onclick="createFolder()">+ Папка</button>
    </div>

    <div class="chips">
      <button class="chip ${ownerFilter === "all" ? "active" : ""}" onclick="ownerFilter='all';render()">Все</button>
      <button class="chip ${ownerFilter === "mine" ? "active" : ""}" onclick="ownerFilter='mine';render()">Мои</button>
      <button class="chip ${ownerFilter === "partner" ? "active" : ""}" onclick="ownerFilter='partner';render()">Партнёра</button>
      <button class="chip ${hideClaimed ? "active" : ""}" onclick="hideClaimed=!hideClaimed;render()">Скрыть занятые</button>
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

    ${wishes.length ? wishes.map((w) => {
      const isMine = Number(w.owner_id) === Number(tgUser.id);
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
  const text = (input?.value || "").trim();
  if (!text) return;
  sendAction("add_note", { text });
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