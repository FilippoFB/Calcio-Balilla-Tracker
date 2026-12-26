const ADMIN_CREDENTIALS_KEY = 'adminCredentials';
const ADMIN_LOG_KEY = 'teamExtractionLog';
const DEFAULT_ADMIN_CREDENTIALS = {
  username: 'filippofb',
  password: 'Blllflpp96!'
};

function escapeAdminHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

async function hashAdminText(value) {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function getAdminCredentials() {
  try {
    const stored = JSON.parse(localStorage.getItem(ADMIN_CREDENTIALS_KEY) || 'null');
    if (stored && stored.username && stored.passwordHash) return stored;
  } catch (error) {
    console.error('Errore lettura credenziali admin', error);
  }

  const credentials = {
    username: DEFAULT_ADMIN_CREDENTIALS.username,
    passwordHash: await hashAdminText(DEFAULT_ADMIN_CREDENTIALS.password)
  };
  localStorage.setItem(ADMIN_CREDENTIALS_KEY, JSON.stringify(credentials));
  return credentials;
}

function getDeviceLabel() {
  const platform = navigator.platform || 'Piattaforma sconosciuta';
  const browser = navigator.userAgent || 'Browser sconosciuto';
  return `${platform} — ${browser}`;
}

function getExtractionLog() {
  try {
    const stored = JSON.parse(localStorage.getItem(ADMIN_LOG_KEY) || '[]');
    return Array.isArray(stored) ? stored : [];
  } catch (error) {
    console.error('Errore lettura log estrazioni', error);
    return [];
  }
}

function getLocalDateValue(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function recordTeamExtraction(type, timestamp) {
  const log = getExtractionLog();
  log.unshift({
    timestamp: timestamp || new Date().toISOString(),
    type,
    device: getDeviceLabel()
  });
  localStorage.setItem(ADMIN_LOG_KEY, JSON.stringify(log.slice(0, 200)));
}

window.recordTeamExtraction = recordTeamExtraction;

function createModal(className) {
  const oldModal = document.getElementById('admin-modal');
  if (oldModal) oldModal.remove();

  const modal = document.createElement('div');
  modal.id = 'admin-modal';
  modal.className = 'modal-backdrop';
  modal.innerHTML = `
    <div class="modal-card ${className}">
      <div class="modal-header">
        <div>
          <span class="eyebrow">Area riservata</span>
          <h2>Amministrazione</h2>
        </div>
        <button type="button" class="icon-button admin-close-btn" aria-label="Chiudi">×</button>
      </div>
      <div class="admin-modal-content"></div>
    </div>
  `;
  modal.querySelector('.admin-close-btn').addEventListener('click', () => modal.remove());
  document.body.appendChild(modal);
  return modal;
}

function renderLoginModal() {
  const modal = createModal('admin-login-card');
  const content = modal.querySelector('.admin-modal-content');
  content.innerHTML = `
    <form class="admin-login-form">
      <label>Username
        <input type="text" id="admin-username" autocomplete="username" required>
      </label>
      <label>Password
        <input type="password" id="admin-password" autocomplete="current-password" required>
      </label>
      <p class="admin-error" role="alert"></p>
      <button type="submit" class="btn-primary">Accedi</button>
    </form>
  `;

  content.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    const username = document.getElementById('admin-username').value.trim();
    const password = document.getElementById('admin-password').value;
    const error = content.querySelector('.admin-error');
    const credentials = await getAdminCredentials();

    if (username !== credentials.username ||
        await hashAdminText(password) !== credentials.passwordHash) {
      error.textContent = 'Username o password non validi.';
      return;
    }

    renderAdminPanel(modal);
  });
}

function renderAdminPanel(modal) {
  const content = modal.querySelector('.admin-modal-content');
  modal.querySelector('.modal-card').classList.remove('admin-login-card');
  modal.querySelector('.modal-card').classList.add('admin-panel-card');

  content.innerHTML = `
    <section class="admin-section">
      <h3>Cambia credenziali</h3>
      <form class="admin-credentials-form">
        <label>Nuovo username
          <input type="text" id="admin-new-username" autocomplete="username" required>
        </label>
        <label>Nuova password
          <input type="password" id="admin-new-password" autocomplete="new-password" required>
        </label>
        <p class="admin-error" role="alert"></p>
        <button type="submit" class="btn-primary">Salva credenziali</button>
      </form>
    </section>
    <section class="admin-section">
      <h3>Owl club</h3>
      <form id="owl-admin-setting-form" class="admin-credentials-form">
        <label>Elo necessari per 1 gufo
          <input type="number" id="owl-elo-per-gufo" min="1" step="1" required>
        </label>
        <button type="submit" class="btn-primary">Salva prezzo Elo</button>
      </form>
    </section>
    <section class="admin-section">
      <h3>Log estrazioni squadre</h3>
      <div class="admin-log-controls">
        <label>Ricerca
          <input type="search" id="admin-log-search" placeholder="Tipo o dispositivo">
        </label>
        <label>Tipo
          <select id="admin-log-type">
            <option value="">Tutti</option>
            <option value="standard">Standard</option>
            <option value="infame">Infame</option>
          </select>
        </label>
        <label>Da
          <input type="date" id="admin-log-from">
        </label>
        <label>A
          <input type="date" id="admin-log-to">
        </label>
      </div>
      <div class="admin-log-delete">
        <label>Elimina log più vecchi del
          <input type="date" id="admin-log-cutoff">
        </label>
        <button type="button" id="admin-log-delete-btn" class="danger-button">
          Elimina vecchi log
        </button>
      </div>
      <div class="table-scroll">
        <table class="admin-log-table">
          <thead>
            <tr>
              <th>Orario</th>
              <th>Tipo</th>
              <th>Dispositivo/browser</th>
            </tr>
          </thead>
          <tbody id="admin-log-body"></tbody>
        </table>
      </div>
    </section>
  `;

  content.querySelector('.admin-credentials-form').addEventListener('submit', async event => {
    event.preventDefault();
    const username = document.getElementById('admin-new-username').value.trim();
    const password = document.getElementById('admin-new-password').value;
    const error = content.querySelector('.admin-error');

    if (!username || !password) {
      error.textContent = 'Username e password sono obbligatori.';
      return;
    }

    localStorage.setItem(ADMIN_CREDENTIALS_KEY, JSON.stringify({
      username,
      passwordHash: await hashAdminText(password)
    }));
    error.textContent = '';
    alert('Credenziali aggiornate.');
  });

  const owlSettingForm = content.querySelector('#owl-admin-setting-form');
  if (owlSettingForm) {
    owlSettingForm.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        await window.saveOwlAdminSettings();
        alert('Prezzo Elo aggiornato.');
      } catch (error) {
        console.error(error);
        alert(`Errore aggiornamento prezzo: ${error.message || error}`);
      }
    });
  }

  if (typeof window.loadOwlAdminSettings === 'function') {
    window.loadOwlAdminSettings().catch(error => {
      console.error(error);
      alert(`Errore caricamento prezzo Elo: ${error.message || error}`);
    });
  }

  const body = content.querySelector('#admin-log-body');
  const filters = {
    search: content.querySelector('#admin-log-search'),
    type: content.querySelector('#admin-log-type'),
    from: content.querySelector('#admin-log-from'),
    to: content.querySelector('#admin-log-to')
  };

  const refreshLog = () => renderExtractionLog(body, filters);
  Object.values(filters).forEach(control => {
    control.addEventListener(control.tagName === 'SELECT' || control.type === 'date'
      ? 'change'
      : 'input', refreshLog);
  });

  content.querySelector('#admin-log-delete-btn').addEventListener('click', () => {
    const cutoff = content.querySelector('#admin-log-cutoff').value;
    if (!cutoff) {
      alert('Seleziona una data.');
      return;
    }
    if (!confirm(`Eliminare tutte le estrazioni precedenti al ${cutoff}?`)) return;

    const cutoffTimestamp = new Date(`${cutoff}T00:00:00`).getTime();
    const retained = getExtractionLog().filter(entry =>
      new Date(entry.timestamp).getTime() >= cutoffTimestamp
    );
    localStorage.setItem(ADMIN_LOG_KEY, JSON.stringify(retained));
    refreshLog();
  });

  refreshLog();
}

function renderExtractionLog(body, filters = {}) {
  const log = getExtractionLog();
  const search = (filters.search ? filters.search.value : '').trim().toLowerCase();
  const type = filters.type ? filters.type.value : '';
  const from = filters.from ? filters.from.value : '';
  const to = filters.to ? filters.to.value : '';

  const filtered = log.filter(entry => {
    const dateValue = getLocalDateValue(entry.timestamp);
    const searchable = `${entry.type} ${entry.device}`.toLowerCase();

    if (search && !searchable.includes(search)) return false;
    if (type && entry.type !== type) return false;
    if (from && dateValue < from) return false;
    if (to && dateValue > to) return false;
    return true;
  });

  body.innerHTML = filtered.length
    ? filtered.map(entry => `
      <tr>
        <td>${escapeAdminHtml(new Date(entry.timestamp).toLocaleString('it-IT'))}</td>
        <td>${entry.type === 'infame' ? 'Infame' : 'Standard'}</td>
        <td>${escapeAdminHtml(entry.device)}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="3">Nessuna estrazione trovata.</td></tr>';
}

document.addEventListener('DOMContentLoaded', () => {
  const adminButton = document.getElementById('admin-btn');
  if (adminButton) adminButton.addEventListener('click', renderLoginModal);
});
