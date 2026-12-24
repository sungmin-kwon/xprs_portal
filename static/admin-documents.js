(() => {
  "use strict";

  const SHOWN = 5;  // papers shown per pool before "Show all"
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
  const SOURCE_LABELS = { pubmed_bulk: "PubMed bulk", europe_pmc: "Europe PMC", semanticscholar: "Semantic Scholar" };

  const state = { index: null, gene: null, papers: [], expanded: new Set(), query: "", pendingDelete: null };

  async function getJson(path, options = {}) {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.json();
  }

  // ---- Access: #token=… in the URL is swapped for a cookie, otherwise ask for the code.
  async function submitAccessCode(token) {
    return fetch("/api/admin/access", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: token ? { "X-XPRS-Admin-Token": token } : {},
    });
  }

  function clearFragment() {
    if (!window.location.hash) return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  async function establishAccess() {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    try {
      const response = await submitAccessCode(token);
      clearFragment();
      if (response.ok) return;
    } catch (_error) {
      clearFragment();
    }
    await new Promise((resolve) => {
      const dialog = $("access-dialog");
      dialog.addEventListener("cancel", (event) => event.preventDefault());
      dialog.showModal();
      $("access-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const code = $("access-code").value.trim();
        if (!code) return;
        $("access-status").textContent = "Checking…";
        try {
          const response = await submitAccessCode(code);
          if (!response.ok) { $("access-status").textContent = "The access code was not accepted."; return; }
          $("access-code").value = "";
          dialog.close();
          resolve();
        } catch (_error) {
          $("access-status").textContent = "Unable to verify the access code. Please try again.";
        }
      });
    });
  }

  // ---- Index summary and gene list
  function renderSummary() {
    const index = state.index;
    const parts = index.source === "pubmed_bulk"
      ? [`Bulk index · PubTator3 release <strong>${esc(index.pubtator_release || "unknown")}</strong> · built <strong>${esc((index.built || "unknown").slice(0, 10))}</strong>`]
      : ["Index built by live search"];
    parts.push(
      `<strong>${index.gene_count.toLocaleString()}</strong> genes`,
      `<strong>${index.pool_count.toLocaleString()}</strong> pools`,
      `<strong>${index.empty_pool_count.toLocaleString()}</strong> empty`,
      `<strong>${index.document_count.toLocaleString()}</strong> documents`,
      `Live search <strong>${index.live_search ? "on" : "off"}</strong>`,
    );
    $("summary").innerHTML = parts.map((p) => `<span>${p}</span>`).join("") + '<a class="portal-link" href="/">XPRS Portal</a>';
    $("retrieval-link").hidden = !index.live_search;
  }

  function renderList() {
    const query = $("gene-search").value.trim().toUpperCase();
    const gapsOnly = $("gaps-only").checked;
    const genes = state.index.genes.filter((g) => (!query || g.gene.toUpperCase().includes(query)) && (!gapsOnly || g.has_empty_disease_pool));
    const shown = genes.slice(0, 400);  // keeps the list responsive; search narrows it
    $("list-status").textContent = genes.length > shown.length ? `${plural(genes.length, "gene")}, first 400 shown` : plural(genes.length, "gene");
    $("gene-list").innerHTML = shown.map((g) => `<button type="button" data-gene="${esc(g.gene)}" class="${g.gene === state.gene ? "is-active" : ""}">
        <span>${esc(g.gene)}${g.has_empty_disease_pool ? '<span class="gap-dot" title="Has an empty disease pool"></span>' : ""}</span>
        <span class="count">${g.documents}</span></button>`).join("");
  }

  // ---- One gene: its pools and papers
  async function selectGene(gene) {
    state.gene = gene;
    state.expanded.clear();
    state.query = "";
    $("show-coverage").classList.remove("is-active");
    renderList();
    const url = new URL(window.location.href);
    url.searchParams.set("gene", gene);
    history.replaceState(null, "", url.pathname + url.search);
    $("view").innerHTML = '<p class="message">Loading papers…</p>';
    try {
      const papers = [];
      for (let offset = 0; ; offset += 200) {
        const page = await getJson(`/api/admin/documents?gene=${encodeURIComponent(gene)}&limit=200&offset=${offset}`);
        papers.push(...page.documents);
        if (papers.length >= page.total || !page.documents.length) break;
      }
      if (state.gene !== gene) return;  // another gene was picked meanwhile
      state.papers = papers;
      renderGene();
    } catch (error) {
      $("view").innerHTML = `<p class="message error">${esc(error.message)}</p>`;
    }
    window.scrollTo(0, 0);
  }

  function poolKey(pool) { return pool.pool === "general" ? "general" : `phenotype:${pool.phenotype}`; }

  function papersFor(pool) {
    return state.papers
      .filter((p) => (pool.pool === "general" ? p.pool === "general" : p.pool === "phenotype" && p.phenotype === pool.phenotype))
      .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || a.title.localeCompare(b.title));
  }

  function abstractOf(paper) {
    const text = paper.document || "";
    return text.startsWith(paper.title) ? text.slice(paper.title.length).trim() : text;
  }

  function paperRow(paper, i) {
    const meta = [paper.journal, paper.year, paper.pmid ? `PMID ${paper.pmid}` : paper.paper_id].filter(Boolean).map(esc).join(" · ");
    const source = SOURCE_LABELS[paper.source] || paper.source || "unknown";
    return `<details class="row"><summary>
        <span class="rank">${i + 1}</span>
        <span class="title">${esc(paper.title)}<span class="meta">${meta}</span></span>
        <span class="badge ${paper.source === "pubmed_bulk" ? "" : "live"}">${esc(source)}</span></summary>
      <div class="body">${esc(abstractOf(paper))}
        <div class="actions">${paper.url ? `<a href="${esc(paper.url)}" target="_blank" rel="noopener noreferrer">Open paper</a>` : ""}
          <button type="button" data-delete="${esc(paper.id)}">Remove from index…</button></div>
      </div></details>`;
  }

  function renderGene() {
    const gene = state.index.genes.find((g) => g.gene === state.gene);
    if (!gene) { $("view").innerHTML = '<p class="message">Gene not found in the index.</p>'; return; }
    const q = state.query.toLowerCase();
    const pools = gene.pools.map((pool, i) => {
      const all = papersFor(pool);
      const matching = q ? all.filter((p) => `${p.title} ${p.document} ${p.pmid || ""}`.toLowerCase().includes(q)) : all;
      return { pool, i, all, matching, key: poolKey(pool) };
    });
    const total = pools.reduce((n, p) => n + p.all.length, 0);
    const chips = pools.map(({ pool, i, all }) => `<a href="#pool-${i}" class="${all.length ? "" : "empty"}">${esc(pool.label)} · ${all.length}</a>`).join("");
    const sections = pools.map(({ pool, i, all, matching, key }) => {
      const open = state.expanded.has(key) || q;
      const shown = open ? matching : matching.slice(0, SHOWN);
      const label = all.length ? plural(all.length, "paper") : "No papers found";
      let more = "";
      if (matching.length > shown.length) more = `<button type="button" data-expand="${esc(key)}">Show all ${matching.length}</button>`;
      else if (!q && state.expanded.has(key) && matching.length > SHOWN) more = `<button type="button" data-collapse="${esc(key)}" data-pool="pool-${i}">Show fewer</button>`;
      return `<section class="pool ${all.length ? "" : "is-empty"}" id="pool-${i}">
          <header><h3>${esc(pool.label)}</h3><span>${label}</span></header>
          ${shown.map(paperRow).join("")}
          ${more ? `<div class="more">${more}</div>` : ""}
        </section>`;
    }).join("");
    $("view").innerHTML = `<div class="gene-head"><h2>${esc(gene.gene)}</h2><span>${plural(total, "paper")} in ${plural(pools.length, "pool")}</span>
        <input id="paper-search" type="search" placeholder="Search titles, abstracts or PMIDs" value="${esc(state.query)}" /></div>
      <div class="chips">${chips}</div>${sections}`;
  }

  // ---- Coverage by disease
  function renderCoverage() {
    state.gene = null;
    renderList();
    $("show-coverage").classList.add("is-active");
    const rows = state.index.coverage.map((r) => `<tr><td>${esc(r.label)}</td><td>${r.pools.toLocaleString()}</td>
        <td>${r.empty.toLocaleString()} (${Math.round((100 * r.empty) / r.pools)}%)</td><td>${r.median_documents}</td></tr>`).join("");
    $("view").innerHTML = `<div class="gene-head"><h2>Coverage by disease</h2></div>
      ${rows ? `<table><thead><tr><th>Disease</th><th>Gene + disease pools</th><th>Empty</th><th>Median papers per pool</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="message">This index has no pool list (it was not built from the bulk files), so coverage cannot be shown.</p>'}
      <p class="note">Empty pools are expected: most genes have no paper about a given disease. Pools are capped at 25 papers.</p>`;
  }

  // ---- Removing a paper
  function openDelete(id) {
    const paper = state.papers.find((p) => p.id === id);
    if (!paper) return;
    state.pendingDelete = paper;
    $("delete-name").textContent = paper.title;
    $("delete-status").textContent = "";
    $("delete-dialog").showModal();
  }

  async function confirmDelete(event) {
    event.preventDefault();
    const paper = state.pendingDelete;
    if (!paper) return;
    $("delete-status").textContent = "Removing…";
    try {
      await getJson("/api/admin/document-delete", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ document_id: paper.id }),
      });
      state.papers = state.papers.filter((p) => p.id !== paper.id);
      const gene = state.index.genes.find((g) => g.gene === state.gene);
      const pool = gene && gene.pools.find((p) => (paper.pool === "general" ? p.pool === "general" : p.phenotype === paper.phenotype));
      if (pool) { pool.documents -= 1; gene.documents -= 1; }
      state.pendingDelete = null;
      $("delete-dialog").close();
      renderList();
      renderGene();
    } catch (error) {
      $("delete-status").textContent = error.message;
    }
  }

  // ---- Events
  $("gene-list").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-gene]");
    if (button) selectGene(button.dataset.gene);
  });
  $("view").addEventListener("click", (event) => {
    const expand = event.target.closest("button[data-expand]");
    if (expand) { state.expanded.add(expand.dataset.expand); renderGene(); return; }
    const remove = event.target.closest("button[data-delete]");
    if (remove) { openDelete(remove.dataset.delete); return; }
    const collapse = event.target.closest("button[data-collapse]");
    if (!collapse) return;
    state.expanded.delete(collapse.dataset.collapse);
    const poolId = collapse.dataset.pool;
    renderGene();
    // Bring the collapsed pool's header back into view, so a long list does not leave you far below it.
    const header = document.getElementById(poolId);
    if (header && header.getBoundingClientRect().top < 0) header.scrollIntoView({ block: "start" });
  });
  $("view").addEventListener("input", (event) => {
    if (event.target.id !== "paper-search") return;
    state.query = event.target.value;
    renderGene();
    const box = $("paper-search");
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
  $("gene-search").addEventListener("input", renderList);
  $("gaps-only").addEventListener("change", renderList);
  $("show-coverage").addEventListener("click", renderCoverage);
  $("delete-form").addEventListener("submit", confirmDelete);
  $("delete-cancel").addEventListener("click", () => { state.pendingDelete = null; $("delete-dialog").close(); });

  establishAccess()
    .then(() => getJson("/api/admin/literature-index"))
    .then((index) => {
      state.index = index;
      renderSummary();
      const requested = new URL(window.location.href).searchParams.get("gene");
      const first = index.genes.find((g) => g.gene === requested) || index.genes.find((g) => g.documents > 0);
      if (first) selectGene(first.gene); else renderList();
    })
    .catch((error) => {
      $("list-status").textContent = "";
      $("view").innerHTML = `<p class="message error">${esc(error.message || "Unable to load the literature index.")}</p>`;
    });
})();
