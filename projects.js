// Rendert die Projektliste aus projects.json als Karten oder Tabelle,
// mit Suche, Kategorie-Filter und Sortierung. Ansicht und Sortierung bleiben
// in localStorage erhalten, Suche und Kategorie im URL-Query (teilbar).
(function () {
  const root = document.querySelector("[data-projects]");
  if (!root) return;

  const els = {
    search: root.querySelector("[data-search]"),
    chips: root.querySelector("[data-chips]"),
    sort: root.querySelector("[data-sort]"),
    views: root.querySelectorAll("[data-view]"),
    count: root.querySelector("[data-count]"),
    list: root.querySelector("[data-list]"),
  };

  const STORAGE_KEY = "elmarhepp-projects";
  const ALL = "Alle";

  const stored = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch (error) {
      return {};
    }
  })();
  const params = new URLSearchParams(location.search);

  const state = {
    projects: [],
    query: params.get("q") || "",
    category: params.get("kategorie") || ALL,
    sort: stored.sort || "added-desc",
    view: stored.view === "table" ? "table" : "cards",
  };

  const collator = new Intl.Collator("de", { sensitivity: "base" });
  const dateFormat = new Intl.DateTimeFormat("de-DE", {
    month: "short",
    year: "numeric",
  });

  const sorters = {
    "name-asc": (a, b) => collator.compare(a.name, b.name),
    "name-desc": (a, b) => collator.compare(b.name, a.name),
    "added-desc": (a, b) =>
      b.added.localeCompare(a.added) || collator.compare(a.name, b.name),
    "added-asc": (a, b) =>
      a.added.localeCompare(b.added) || collator.compare(a.name, b.name),
    "category-asc": (a, b) =>
      collator.compare(a.category, b.category) ||
      collator.compare(a.name, b.name),
  };

  // Spalte -> [aufsteigend, absteigend] für klickbare Tabellenköpfe
  const columnSorts = {
    name: ["name-asc", "name-desc"],
    category: ["category-asc", "category-asc"],
    added: ["added-asc", "added-desc"],
  };

  const h = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat()) {
      if (child == null) continue;
      node.append(child instanceof Node ? child : String(child));
    }
    return node;
  };

  const hostOf = (project) => {
    try {
      return new URL(project.url).host;
    } catch (error) {
      return project.url;
    }
  };

  const linkAttrs = (project) => ({
    href: project.url,
    target: "_blank",
    rel: "noreferrer",
    download: project.download || null,
  });

  const linkLabel = (project) => project.linkLabel || `${hostOf(project)} →`;

  const badges = (project) =>
    h(
      "span",
      { class: "badges" },
      h("span", { class: "badge" }, project.category),
      project.access !== "öffentlich"
        ? h("span", { class: "badge badge-muted" }, project.access)
        : null,
      project.status !== "live"
        ? h("span", { class: "badge badge-warn" }, project.status)
        : null,
    );

  const saveStored = () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ sort: state.sort, view: state.view }),
      );
    } catch (error) {
      // Ohne Speicher gilt die Wahl nur für diesen Seitenaufruf.
    }
  };

  const syncUrl = () => {
    const next = new URLSearchParams();
    if (state.query) next.set("q", state.query);
    if (state.category !== ALL) next.set("kategorie", state.category);
    const qs = next.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  };

  const visibleProjects = () => {
    const terms = state.query.toLowerCase().split(/\s+/).filter(Boolean);
    return state.projects
      .filter(
        (p) => state.category === ALL || p.category === state.category,
      )
      .filter((p) => {
        if (!terms.length) return true;
        const haystack = [p.name, p.description, p.category, p.access, p.url]
          .join(" ")
          .toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .sort(sorters[state.sort] || sorters["added-desc"]);
  };

  const renderChips = () => {
    const counts = new Map();
    for (const p of state.projects) {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    }
    const categories = [ALL, ...[...counts.keys()].sort(collator.compare)];
    if (!categories.includes(state.category)) state.category = ALL;

    els.chips.replaceChildren(
      ...categories.map((category) =>
        h(
          "button",
          {
            type: "button",
            class: "chip",
            "aria-pressed": String(category === state.category),
            "data-category": category,
          },
          category,
          h(
            "span",
            { class: "chip-count" },
            category === ALL ? state.projects.length : counts.get(category),
          ),
        ),
      ),
    );
  };

  const renderCards = (projects) =>
    h(
      "div",
      { class: "cards" },
      projects.map((p) =>
        h(
          "a",
          { class: "card", ...linkAttrs(p) },
          h(
            "span",
            { class: "card-head" },
            h("span", { class: "icon", "aria-hidden": "true" }, p.icon),
            h("h3", {}, p.name),
          ),
          h("p", { class: "card-text" }, p.description),
          h(
            "span",
            { class: "card-foot" },
            badges(p),
            h("span", { class: "card-link" }, linkLabel(p)),
          ),
        ),
      ),
    );

  const sortHeader = (label, column) => {
    const [asc, desc] = columnSorts[column];
    const direction =
      state.sort === asc
        ? "ascending"
        : state.sort === desc
          ? "descending"
          : "none";
    return h(
      "th",
      { scope: "col", "aria-sort": direction },
      h(
        "button",
        { type: "button", class: "th-sort", "data-column": column },
        label,
        h(
          "span",
          { class: "th-arrow", "aria-hidden": "true" },
          direction === "ascending" ? "▲" : direction === "descending" ? "▼" : "↕",
        ),
      ),
    );
  };

  const renderTable = (projects) =>
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "projects-table" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            sortHeader("Projekt", "name"),
            h("th", { scope: "col", class: "col-desc" }, "Beschreibung"),
            sortHeader("Kategorie", "category"),
            h("th", { scope: "col" }, "Zugang"),
            sortHeader("Seit", "added"),
          ),
        ),
        h(
          "tbody",
          {},
          projects.map((p) =>
            h(
              "tr",
              {},
              h(
                "td",
                { class: "col-name" },
                h(
                  "a",
                  { class: "table-link", ...linkAttrs(p) },
                  h("span", { class: "icon icon-sm", "aria-hidden": "true" }, p.icon),
                  h(
                    "span",
                    {},
                    h("strong", {}, p.name),
                    h("small", {}, p.download ? "Download" : hostOf(p)),
                  ),
                ),
              ),
              h("td", { class: "col-desc" }, p.description),
              h("td", {}, p.category),
              h(
                "td",
                {},
                p.access,
                p.status !== "live"
                  ? h("span", { class: "badge badge-warn" }, p.status)
                  : null,
              ),
              h(
                "td",
                { class: "col-date" },
                h("time", { datetime: p.added }, dateFormat.format(new Date(p.added))),
              ),
            ),
          ),
        ),
      ),
    );

  const render = () => {
    const projects = visibleProjects();

    els.sort.value = state.sort;
    els.views.forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.view === state.view),
      ),
    );
    els.chips.querySelectorAll("[data-category]").forEach((chip) =>
      chip.setAttribute(
        "aria-pressed",
        String(chip.dataset.category === state.category),
      ),
    );
    els.count.textContent =
      projects.length === state.projects.length
        ? `${projects.length} Projekte`
        : `${projects.length} von ${state.projects.length} Projekten`;

    if (!projects.length) {
      els.list.replaceChildren(
        h(
          "p",
          { class: "empty" },
          "Keine Treffer. ",
          h("button", { type: "button", class: "link-button", "data-reset": true }, "Filter zurücksetzen"),
        ),
      );
      return;
    }

    els.list.replaceChildren(
      state.view === "table" ? renderTable(projects) : renderCards(projects),
    );
  };

  // --- Ereignisse ---------------------------------------------------------

  els.search.value = state.query;
  els.search.addEventListener("input", () => {
    state.query = els.search.value.trim();
    syncUrl();
    render();
  });

  els.chips.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-category]");
    if (!chip) return;
    state.category = chip.dataset.category;
    syncUrl();
    render();
  });

  els.sort.addEventListener("change", () => {
    state.sort = els.sort.value;
    saveStored();
    render();
  });

  els.views.forEach((button) =>
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      saveStored();
      render();
    }),
  );

  els.list.addEventListener("click", (event) => {
    const header = event.target.closest("[data-column]");
    if (header) {
      const [asc, desc] = columnSorts[header.dataset.column];
      state.sort = state.sort === asc ? desc : asc;
      saveStored();
      render();
      return;
    }
    if (event.target.closest("[data-reset]")) {
      state.query = "";
      state.category = ALL;
      els.search.value = "";
      syncUrl();
      render();
    }
  });

  // "/" fokussiert die Suche, Escape leert sie.
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && document.activeElement !== els.search) {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      event.preventDefault();
      els.search.focus();
    } else if (event.key === "Escape" && document.activeElement === els.search) {
      els.search.value = "";
      els.search.dispatchEvent(new Event("input"));
    }
  });

  fetch("projects.json", { cache: "no-cache" })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((projects) => {
      state.projects = projects;
      renderChips();
      render();
    })
    .catch(() => {
      els.count.textContent = "";
      els.list.replaceChildren(
        h("p", { class: "empty" }, "Die Projektliste konnte nicht geladen werden."),
      );
    });
})();
