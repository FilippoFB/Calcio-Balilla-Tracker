const SUPABASE_URL = 'https://kmhrtemngtqwwxbslqip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_kMj0edpjsMIAr2s9YJdm1Q_xSra5u21';
const TRACKER_RELEASE_API =
  'https://api.github.com/repos/FilippoFB/Calcio-Balilla-Tracker/releases/latest';
const TRACKER_VERSION_FALLBACK = 'v2.1';

if (!window.supabase || typeof window.supabase.createClient !== 'function') {
  throw new Error('Supabase JS non disponibile.');
}

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.supabaseClient = supabaseClient;

function toSnapshot(rows) {
  return {
    docs: rows.map(row => ({
      id: row.id,
      data: () => row
    }))
  };
}

class SupabaseCollectionQuery {
  constructor(table) {
    this.table = table;
    this.ordering = null;
  }

  orderBy(field, direction = 'asc') {
    this.ordering = { field, direction };
    return this;
  }

  async get() {
    let query = supabaseClient.from(this.table).select('*');
    if (this.ordering) {
      query = query.order(this.ordering.field, {
        ascending: this.ordering.direction === 'asc'
      });
    }

    const { data, error } = await query;
    if (error) throw error;
    return toSnapshot(data || []);
  }

  async add(values) {
    const { data, error } = await supabaseClient
      .from(this.table)
      .insert(values)
      .select()
      .single();

    if (error) throw error;
    return { id: data.id };
  }

  doc(id) {
    return {
      update: async values => {
        const { error } = await supabaseClient
          .from(this.table)
          .update(values)
          .eq('id', id);

        if (error) throw error;
      },
      delete: async () => {
        const { error } = await supabaseClient
          .from(this.table)
          .delete()
          .eq('id', id);

        if (error) throw error;
      }
    };
  }
}

window.db = {
  collection(table) {
    return new SupabaseCollectionQuery(table);
  },
  rpc(functionName, args = {}) {
    return supabaseClient.rpc(functionName, args);
  }
};

let campionati = [];
let partite = [];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

async function caricaCampionati() {
  const snapshot = await window.db
    .collection('championship')
    .orderBy('data_inizio', 'desc')
    .get();

  campionati = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  aggiornaTendinaCampionati();
}

async function caricaPartite() {
  const snapshot = await window.db.collection('matches').get();
  partite = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

function aggiornaTendinaCampionati() {
  const select = document.getElementById('campionato-select');
  if (!select) return;

  select.innerHTML = '<option value="global">Campionato globale</option>' +
    campionati.map(campionato =>
      `<option value="${campionato.id}">
        ${escapeHtml(campionato.nome)} (${escapeHtml(campionato.data_inizio)} -
        ${escapeHtml(campionato.data_fine || 'in corso')})
      </option>`
    ).join('');
}

function filtraPartiteCampionato(campionatoId) {
  if (campionatoId === 'global') return partite;

  const campionato = campionati.find(item => item.id === campionatoId);
  if (!campionato) return partite;

  return partite.filter(match => {
    const data = match.data_partita.split('T')[0];
    if (!campionato.data_fine || campionato.attivo) {
      return data >= campionato.data_inizio;
    }
    return data >= campionato.data_inizio && data <= campionato.data_fine;
  });
}

async function displayStatisticsFiltered(matches) {
  if (typeof window.displayStatistics === 'function') {
    await window.displayStatistics(matches);
  }
}

async function updateStatistics() {
  await caricaPartite();
  await displayStatisticsFiltered(partite);
  if (typeof window.refreshInsights === 'function') {
    window.refreshInsights(partite);
  }
}

window.updateStatistics = updateStatistics;
window.matchesCollection = campionatoId => ({
  get: async () => {
    await caricaPartite();
    const matches = filtraPartiteCampionato(campionatoId || 'global');
    return toSnapshot(matches);
  }
});

function setupMatchForm() {
  const form = document.getElementById('match-form');
  if (!form) return;

  form.addEventListener('submit', async event => {
    event.preventDefault();

    const values = {
      rosso_att: form.elements.rosso_att.value,
      rosso_dif: form.elements.rosso_dif.value,
      blu_att: form.elements.blu_att.value,
      blu_dif: form.elements.blu_dif.value,
      gol_rosso: parseInt(form.elements.gol_rosso.value, 10),
      gol_blu: parseInt(form.elements.gol_blu.value, 10),
      data_partita: new Date().toISOString()
    };

    const players = [
      values.rosso_att,
      values.rosso_dif,
      values.blu_att,
      values.blu_dif
    ];

    if (new Set(players).size !== players.length) {
      alert('Ogni giocatore può occupare un solo ruolo nella partita.');
      return;
    }

    try {
      const match = await window.db.collection('matches').add(values);
      alert('Partita salvata!');
      form.elements.gol_rosso.value = '0';
      form.elements.gol_blu.value = '0';
      await updateStatistics();
      if (typeof window.displayMatches === 'function') {
        await window.displayMatches();
      }
      if (typeof window.settleOwlBets === 'function') {
        try {
          await window.settleOwlBets(match.id);
        } catch (settlementError) {
          console.error(settlementError);
          alert('Partita salvata, ma la chiusura delle scommesse Owl club è fallita.');
        }
      }
    } catch (error) {
      console.error(error);
      alert(`Errore nel salvataggio: ${error.message || error}`);
    }
  });
}

function setupTeamSwaps() {
  const swapColorsButton = document.getElementById('swap-colors-btn');
  if (swapColorsButton) swapColorsButton.addEventListener('click', () => {
    const rossoAtt = document.getElementById('rosso_att').value;
    const rossoDif = document.getElementById('rosso_dif').value;
    const bluAtt = document.getElementById('blu_att').value;
    const bluDif = document.getElementById('blu_dif').value;

    document.getElementById('rosso_att').value = bluAtt;
    document.getElementById('rosso_dif').value = bluDif;
    document.getElementById('blu_att').value = rossoAtt;
    document.getElementById('blu_dif').value = rossoDif;
  });

  const swapRedButton = document.getElementById('swap-rosso-btn');
  if (swapRedButton) swapRedButton.addEventListener('click', () => {
    const att = document.getElementById('rosso_att');
    const dif = document.getElementById('rosso_dif');
    [att.value, dif.value] = [dif.value, att.value];
  });

  const swapBlueButton = document.getElementById('swap-blu-btn');
  if (swapBlueButton) swapBlueButton.addEventListener('click', () => {
    const att = document.getElementById('blu_att');
    const dif = document.getElementById('blu_dif');
    [att.value, dif.value] = [dif.value, att.value];
  });
}

function setupChampionshipModal() {
  const button = document.getElementById('gestisci-campionati-btn');
  if (!button) return;

  button.addEventListener('click', () => {
    const oldModal = document.getElementById('modale-campionati');
    if (oldModal) oldModal.remove();

    const modal = document.createElement('div');
    modal.id = 'modale-campionati';
    modal.className = 'modal-backdrop';

    const oggi = new Date().toISOString().split('T')[0];
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div>
            <span class="eyebrow">Configurazione</span>
            <h2>Gestione campionati</h2>
          </div>
          <button id="camp-close-btn" class="icon-button" type="button" aria-label="Chiudi">×</button>
        </div>

        <div class="championship-create">
          <h3>Nuovo campionato</h3>
          <div class="championship-fields">
            <label>Nome
              <input type="text" id="camp-nome">
            </label>
            <label>Data inizio
              <input type="date" id="camp-inizio" value="${oggi}">
            </label>
            <label>Data fine
              <input type="date" id="camp-fine">
            </label>
            <label class="checkbox-label">
              <input type="checkbox" id="camp-attivo" checked>
              Attivo
            </label>
            <button id="camp-crea-btn" class="btn-primary" type="button">Aggiungi</button>
          </div>
        </div>

        <h3>Campionati esistenti</h3>
        <div id="campionati-list" class="table-scroll"></div>
      </div>
    `;

    document.body.appendChild(modal);
    document.getElementById('camp-close-btn').addEventListener('click', () => modal.remove());

    document.getElementById('camp-crea-btn').addEventListener('click', async () => {
      const nome = document.getElementById('camp-nome').value.trim();
      const dataInizio = document.getElementById('camp-inizio').value;
      const dataFine = document.getElementById('camp-fine').value;
      const attivo = document.getElementById('camp-attivo').checked;

      if (!nome || !dataInizio) {
        alert('Nome e data inizio sono obbligatori.');
        return;
      }

      try {
        await window.db.collection('championship').add({
          nome,
          data_inizio: dataInizio,
          data_fine: dataFine || null,
          attivo
        });
        await caricaCampionati();
        renderCampionatiList();
        document.getElementById('camp-nome').value = '';
        document.getElementById('camp-inizio').value = oggi;
        document.getElementById('camp-fine').value = '';
        document.getElementById('camp-attivo').checked = true;
      } catch (error) {
        console.error(error);
        alert(`Errore nel campionato: ${error.message || error}`);
      }
    });

    function renderCampionatiList() {
      const container = document.getElementById('campionati-list');
      container.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Data inizio</th>
              <th>Data fine</th>
              <th>Attivo</th>
              <th>Azioni</th>
            </tr>
          </thead>
          <tbody>
            ${campionati.map(campionato => `
              <tr>
                <td>
                  <input type="text" value="${escapeHtml(campionato.nome)}"
                    onchange="window.aggiornaCampoCampionato('${campionato.id}', 'nome', this.value)">
                </td>
                <td>
                  <input type="date" value="${campionato.data_inizio}"
                    onchange="window.aggiornaCampoCampionato('${campionato.id}', 'data_inizio', this.value)">
                </td>
                <td>
                  <input type="date" value="${campionato.data_fine || ''}"
                    onchange="window.aggiornaCampoCampionato('${campionato.id}', 'data_fine', this.value || null)">
                </td>
                <td>
                  <input type="checkbox" ${campionato.attivo ? 'checked' : ''}
                    onchange="window.aggiornaCampoCampionato('${campionato.id}', 'attivo', this.checked)">
                </td>
                <td>
                  <button type="button" class="danger-button"
                    data-name="${escapeHtml(campionato.nome)}"
                    onclick="window.eliminaCampionato('${campionato.id}', this.dataset.name)">
                    Elimina
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    window.aggiornaCampoCampionato = async (id, campo, valore) => {
      if (!['nome', 'data_inizio', 'data_fine', 'attivo'].includes(campo)) return;

      try {
        await window.db.collection('championship').doc(id).update({ [campo]: valore });
        await caricaCampionati();
        renderCampionatiList();
      } catch (error) {
        console.error(error);
        alert(`Errore aggiornamento: ${error.message || error}`);
      }
    };

    window.eliminaCampionato = async (id, nome) => {
      if (!confirm(`Vuoi eliminare il campionato "${nome}"?`)) return;

      try {
        await window.db.collection('championship').doc(id).delete();
        await caricaCampionati();
        renderCampionatiList();
      } catch (error) {
        console.error(error);
        alert(`Errore eliminazione: ${error.message || error}`);
      }
    };

    renderCampionatiList();
  });
}

async function setupFooter() {
  const version = document.getElementById('tracker-version');
  const kFactor = document.getElementById('tracker-k-factor');

  if (version) {
    version.textContent = TRACKER_VERSION_FALLBACK;
    try {
      const response = await fetch(TRACKER_RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!response.ok) {
        throw new Error(`GitHub release HTTP ${response.status}`);
      }
      const release = await response.json();
      if (!release.tag_name) {
        throw new Error('Tag della release GitHub non disponibile.');
      }
      version.textContent = release.tag_name;
    } catch (error) {
      console.error('Errore caricamento versione GitHub', error);
    }
  }

  if (kFactor) {
    const factor = typeof window.getEloKFactor === 'function'
      ? window.getEloKFactor()
      : 32;
    kFactor.textContent = factor;
  }
}

function setupTheme() {
  const toggle = document.getElementById('theme-toggle');
  if (!toggle) return;

  const icon = toggle.querySelector('.theme-icon');
  const label = toggle.querySelector('.theme-label');
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = theme;
    toggle.setAttribute('aria-pressed', String(isDark));
    toggle.setAttribute('aria-label', isDark ? 'Attiva tema chiaro' : 'Attiva tema scuro');
    if (icon) icon.textContent = isDark ? '☀' : '☾';
    if (label) label.textContent = isDark ? 'Tema chiaro' : 'Tema scuro';
    if (themeMeta) themeMeta.content = isDark ? '#111827' : '#f4f5f7';
    window.dispatchEvent(new CustomEvent('themechange', {
      detail: { theme }
    }));
  }

  applyTheme(document.documentElement.dataset.theme || 'light');

  toggle.addEventListener('click', () => {
    const nextTheme = document.documentElement.dataset.theme === 'dark'
      ? 'light'
      : 'dark';
    localStorage.setItem('theme', nextTheme);
    applyTheme(nextTheme);
  });
}

function setupTabs() {
  const tabs = Array.from(document.querySelectorAll('[role="tab"][data-tab-target]'));
  const panels = tabs
    .map(tab => document.getElementById(tab.dataset.tabTarget))
    .filter(Boolean);

  if (!tabs.length || !panels.length) return;

  function activateTab(tab, updateHash = true) {
    const targetPanel = document.getElementById(tab.dataset.tabTarget);
    if (!targetPanel) return;

    tabs.forEach(item => {
      const isActive = item === tab;
      item.setAttribute('aria-selected', String(isActive));
      item.tabIndex = isActive ? 0 : -1;
    });

    panels.forEach(panel => {
      panel.hidden = panel !== targetPanel;
    });

    window.dispatchEvent(new CustomEvent('tabchange', {
      detail: { panelId: targetPanel.id }
    }));

    localStorage.setItem('activeTab', tab.dataset.tabTarget);
    if (updateHash) {
      history.replaceState(null, '', `#${targetPanel.id}`);
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(tab));
    tab.addEventListener('keydown', event => {
      let nextIndex = index;

      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      else return;

      event.prevent();
      activateTab(tabs[nextIndex]);
      tabs[nextIndex].focus();
    });
  });

  const hashTarget = window.location.hash.slice(1);
  const storedTarget = localStorage.getItem('activeTab');
  const hashTab = tabs.find(tab => tab.dataset.tabTarget === hashTarget);
  const storedTab = tabs.find(tab => tab.dataset.tabTarget === storedTarget);
  activateTab(hashTab || storedTab || tabs[0], false);
}

document.addEventListener('DOMContentLoaded', async () => {
  setupTheme();
  setupFooter();
  setupTabs();
  setupMatchForm();
  setupTeamSwaps();
  setupChampionshipModal();

  try {
    await caricaCampionati();
    await caricaPartite();
    await displayStatisticsFiltered(partite);
    if (typeof window.refreshInsights === 'function') {
      window.refreshInsights(partite);
    }
  } catch (error) {
    console.error(error);
    alert(`Errore caricamento dati: ${error.message || error}`);
  }

  const campionatoSelect = document.getElementById('campionato-select');
  if (campionatoSelect) campionatoSelect.addEventListener('change', async event => {
    const matches = filtraPartiteCampionato(event.target.value);
    await displayStatisticsFiltered(matches);
    if (typeof window.refreshInsights === 'function') {
      window.refreshInsights(matches);
    }
  });
});
