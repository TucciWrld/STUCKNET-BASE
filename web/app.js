const $ = (selector) => document.querySelector(selector);
const notice = $('#notice');
function showNotice(message, error = false) { notice.textContent = message; notice.classList.toggle('error', error); notice.hidden = false; setTimeout(() => { notice.hidden = true; }, 4500); }
async function api(path, options) {
  const response = await fetch(path, { headers: { 'content-type': 'application/json', ...(options?.headers || {}) }, ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}
function renderProjects(projects) {
  $('#nav-project-count').textContent = projects.length;
  const list = $('#project-list');
  if (!projects.length) {
    list.innerHTML = '<div class="empty"><div class="empty-icon">◈</div><strong>No projects yet</strong><p>Create your first project to get started.</p></div>';
    return;
  }
  list.innerHTML = projects.map((p) => `<div class="project-row"><span class="project-avatar">${escapeHtml(p.name.slice(0, 1).toUpperCase())}</span><span class="project-info"><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.description || 'No description')}</small></span><span class="project-slug">${escapeHtml(p.slug)}</span><span class="badge">ACTIVE</span></div>`).join('');
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
async function refresh() {
  try {
    const [health, overview, projects] = await Promise.all([api('/api/health'), api('/api/overview'), api('/api/projects')]);
    $('#side-api').textContent = 'Online'; $('#api-health').textContent = 'Operational'; $('#db-health').textContent = health.database; $('#migration-health').textContent = `v${overview.migrationVersion}`;
    $('#health-badge').textContent = 'OPERATIONAL'; $('#health-badge').classList.remove('pending');
    $('#metric-projects').textContent = overview.projects; $('#metric-tables').textContent = overview.tables; $('#metric-requests').textContent = overview.requests ?? '—'; $('#metric-files').textContent = overview.storedFiles ?? '—';
    renderProjects(projects.data);
  } catch (error) {
    $('#side-api').textContent = 'Offline'; $('#api-health').textContent = 'Unavailable'; $('#db-health').textContent = 'Unavailable'; $('#health-badge').textContent = 'OFFLINE'; $('#health-badge').classList.add('pending');
    showNotice(`Backend connection failed: ${error.message}`, true);
  }
}
const dialog = $('#project-dialog');
$('#create-open').addEventListener('click', () => { $('#form-error').textContent = ''; dialog.showModal(); $('#project-name').focus(); });
$('#create-close').addEventListener('click', () => dialog.close());
$('#cancel-create').addEventListener('click', () => dialog.close());
$('#refresh').addEventListener('click', refresh);
$('#project-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#submit-project'); button.disabled = true;
  try {
    const form = new FormData(event.currentTarget);
    const result = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name: form.get('name'), description: form.get('description') }) });
    dialog.close(); event.currentTarget.reset(); await refresh(); showNotice(`Project “${result.data.name}” created and saved.`);
  } catch (error) { $('#form-error').textContent = error.message; }
  finally { button.disabled = false; }
});
refresh();
