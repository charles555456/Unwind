/*
 * Unwind cards — a private feed of swipeable note cards.
 *
 * Each card set is one note (a video, a post, an article) distilled into a
 * few slides. The heptabase-ig-cards skill writes them into the `cards`
 * table (supabase/migration-v5-cards.sql); this page reads them after
 * unlocking. Leans on the main script's globals: sb, storedPassword,
 * isPrivate, currentPage, navigate.
 */
(function () {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const q = (s, root) => (root || document).querySelector(s);
  const qa = (s, root) => Array.from((root || document).querySelectorAll(s));

  const state = { tab: 'new', items: [], loaded: false };

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, Object.assign({ pw: storedPassword }, args || {}));
    if (error) {
      const msg = error.message || String(error);
      const missing = error.code === 'PGRST202' || /could not find the function|schema cache/i.test(msg);
      const err = new Error(msg);
      err.missing = missing;
      throw err;
    }
    return data;
  }

  function fmtDay(s) {
    const d = new Date(s);
    return isNaN(d) ? '' : d.toLocaleDateString('zh-TW', { month: 'short', day: 'numeric' });
  }

  // Line breaks in slide text are kept; nothing else is interpreted.
  const lines = s => esc(s).replace(/\n/g, '<br>');

  function slideHtml(sl, i, total, card) {
    const kind = sl.kind || (i === 0 ? 'cover' : 'point');
    const num = kind === 'point' ? `<span class="c-num">${String(i).padStart(2, '0')}</span>` : '';
    const foot = `<div class="c-foot"><span>${esc(card.area || 'Unwind')}</span><span>${i + 1} / ${total}</span></div>`;
    if (kind === 'cover') {
      return `<div class="c-slide c-cover" data-i="${i}">
        <div class="c-dust" aria-hidden="true"></div>
        <div class="c-text">
          <h3 class="c-head">${lines(sl.heading)}</h3>
          ${sl.body ? `<p class="c-body">${lines(sl.body)}</p>` : ''}
        </div>${foot}</div>`;
    }
    if (kind === 'source') {
      const link = card.source_url && /^https?:\/\//.test(card.source_url)
        ? `<a href="${esc(card.source_url)}" target="_blank" rel="noopener">打開原始來源</a>` : '';
      return `<div class="c-slide c-source" data-i="${i}">
        <div class="c-text">
          <p class="c-label">來源</p>
          <h3 class="c-head small">${lines(sl.heading || card.source)}</h3>
          ${sl.body ? `<p class="c-body">${lines(sl.body)}</p>` : ''}
          ${link}
        </div>${foot}</div>`;
    }
    return `<div class="c-slide c-${kind === 'action' ? 'action' : 'point'}" data-i="${i}">
      <div class="c-text">
        ${kind === 'action' ? '<p class="c-label">我要怎麼用</p>' : num}
        <h3 class="c-head">${lines(sl.heading)}</h3>
        ${sl.body ? `<p class="c-body">${lines(sl.body)}</p>` : ''}
      </div>${foot}</div>`;
  }

  function cardHtml(card) {
    const slides = Array.isArray(card.slides) ? card.slides : [];
    return `<article class="c-card ${card.read_at ? 'read' : ''}" data-card="${card.id}">
      <header class="c-meta">
        <span>${esc(fmtDay(card.created_at))}${card.area ? ' · ' + esc(card.area) : ''}</span>
        <span class="c-actions">
          <button class="c-act" data-card-archive="${card.id}">${card.archived ? '移回' : '封存'}</button>
        </span>
      </header>
      <div class="c-track" tabindex="0" aria-label="${esc(card.title)}，左右滑動">
        ${slides.map((s, i) => slideHtml(s, i, slides.length, card)).join('')}
      </div>
      <div class="c-dots" aria-hidden="true">${slides.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>
    </article>`;
  }

  function draw() {
    const body = q('#cardsBody');
    const fresh = state.items.filter(c => !c.archived);
    const old = state.items.filter(c => c.archived);
    const list = state.tab === 'archived' ? old : fresh;
    q('#cardsSubtitle').textContent = `${fresh.filter(c => !c.read_at).length} 組沒看過 · 共 ${fresh.length} 組`;
    body.innerHTML = `
      <div class="review-toolbar" style="margin-bottom:18px">
        <button class="review-tab ${state.tab === 'new' ? 'active' : ''}" data-cards-tab="new">卡片 ${fresh.length || ''}</button>
        <button class="review-tab ${state.tab === 'archived' ? 'active' : ''}" data-cards-tab="archived">封存 ${old.length || ''}</button>
      </div>
      ${list.length ? list.map(cardHtml).join('')
        : `<p class="x-note" style="padding:28px 0">${state.tab === 'archived' ? '沒有封存的卡片。' : '還沒有卡片。在 Claude 說「把最新的卡片做成圖卡」，就會出現在這裡。'}</p>`}`;
    qa('.c-track', body).forEach(watchTrack);
  }

  // Dots follow the swipe; reaching the last slide marks the set as read.
  function watchTrack(track) {
    const card = track.closest('.c-card');
    const dots = qa('.c-dots i', card);
    let ticking = false;
    track.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const i = Math.round(track.scrollLeft / track.clientWidth);
        dots.forEach((d, k) => d.classList.toggle('on', k === i));
        if (i === dots.length - 1 && !card.classList.contains('read')) markRead(Number(card.dataset.card), card);
      });
    }, { passive: true });
  }

  async function markRead(id, el) {
    el.classList.add('read');
    const item = state.items.find(c => c.id === id);
    if (item) item.read_at = new Date().toISOString();
    const fresh = state.items.filter(c => !c.archived);
    const sub = q('#cardsSubtitle');
    if (sub) sub.textContent = `${fresh.filter(c => !c.read_at).length} 組沒看過 · 共 ${fresh.length} 組`;
    rpc('update_card', { p_id: id, p_read: true, p_archived: null }).catch(() => {});
  }

  async function renderCards() {
    const body = q('#cardsBody');
    if (!body) return;
    if (!isPrivate || !storedPassword) {
      q('#cardsSubtitle').textContent = '圖卡';
      body.innerHTML = `<div class="x-panel"><h3>需要先解鎖</h3><p>卡片只有你自己看得到。先到 Private 輸入密碼。</p>
        <p style="margin-top:14px"><button class="x-btn primary" data-x-goto="private">前往 Private</button></p></div>`;
      return;
    }
    body.innerHTML = '<p class="x-note x-loading">載入中</p>';
    try {
      state.items = (await rpc('get_cards')) || [];
      state.loaded = true;
    } catch (err) {
      body.innerHTML = err.missing
        ? `<div class="x-panel"><h3>資料庫還沒更新</h3><p>到 Supabase 的 SQL Editor 執行 <code>supabase/migration-v5-cards.sql</code>，再重新整理。</p></div>`
        : `<div class="x-panel"><h3>讀取失敗</h3><p>${esc(err.message)}</p></div>`;
      return;
    }
    draw();
  }

  document.addEventListener('click', async e => {
    const tab = e.target.closest('[data-cards-tab]');
    if (tab) { state.tab = tab.dataset.cardsTab; draw(); return; }
    const arch = e.target.closest('[data-card-archive]');
    if (arch) {
      const id = Number(arch.dataset.cardArchive);
      const item = state.items.find(c => c.id === id);
      if (!item) return;
      const to = !item.archived;
      arch.disabled = true;
      try {
        await rpc('update_card', { p_id: id, p_read: null, p_archived: to });
        item.archived = to;
        draw();
      } catch (err) { arch.disabled = false; arch.textContent = '失敗，再試一次'; }
    }
  });

  // Arrow keys move one slide when a track has focus (desktop).
  document.addEventListener('keydown', e => {
    const track = e.target && e.target.classList && e.target.classList.contains('c-track') ? e.target : null;
    if (!track || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    track.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * track.clientWidth, behavior: 'smooth' });
  });

  const baseNavigate = window.navigate;
  window.navigate = function (page) {
    baseNavigate(page);
    if (page === 'cards') { state.tab = 'new'; renderCards(); }
  };

  const baseRenderPrivate = window.renderPrivate;
  window.renderPrivate = function () {
    baseRenderPrivate();
    if (!isPrivate) { state.items = []; state.loaded = false; }
    if (typeof currentPage !== 'undefined' && currentPage === 'cards') renderCards();
  };

  // Opened straight from a #cards link: the main script navigated before this file loaded.
  if (typeof currentPage !== 'undefined' && currentPage === 'cards') renderCards();

  window.UnwindCards = { renderCards };
})();
