const OPENALEX_API = "https://api.openalex.org/sources";
const CROSSREF_API = "https://api.crossref.org/works";
const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";

const sampleJournals = [
  journal("Nature", "NATURE", "0028-0836", 50.5, "Q1", "Multidisciplinary Sciences", "Springer Nature"),
  journal("Science", "SCIENCE", "0036-8075", 44.7, "Q1", "Multidisciplinary Sciences", "AAAS"),
  journal("Nature Communications", "NAT COMMUN", "2041-1723", 14.7, "Q1", "Multidisciplinary Sciences", "Springer Nature"),
  journal("Advanced Science", "ADV SCI", "2198-3844", 14.3, "Q1", "Materials Science, Multidisciplinary", "Wiley"),
  journal("IEEE Transactions on Robotics", "IEEE T ROBOT", "1552-3098", 7.8, "Q1", "Robotics", "IEEE"),
  journal("Robotics and Autonomous Systems", "ROBOT AUTON SYST", "0921-8890", 4.3, "Q2", "Robotics", "Elsevier"),
  journal("IEEE Access", "IEEE ACCESS", "2169-3536", 3.4, "Q2", "Engineering, Electrical & Electronic", "IEEE"),
  journal("Sensors", "SENSORS-BASEL", "1424-8220", 3.5, "Q2", "Instruments & Instrumentation", "MDPI"),
  journal("Applied Sciences", "APPL SCI-BASEL", "2076-3417", 2.5, "Q3", "Engineering, Multidisciplinary", "MDPI"),
  journal("International Journal of Advanced Robotic Systems", "INT J ADV ROBOT SYST", "1729-8814", 2.1, "Q3", "Robotics", "SAGE"),
  journal("Journal of Field Robotics", "J FIELD ROBOT", "1556-4959", 6.1, "Q1", "Robotics", "Wiley"),
  journal("Measurement and Control", "MEAS CONTROL-UK", "0020-2940", 1.8, "Q4", "Automation & Control Systems", "SAGE"),
];

const bundledJcrData = Array.isArray(window.BUNDLED_JCR_DATA) ? window.BUNDLED_JCR_DATA : [];
let journals = bundledJcrData.length ? [...bundledJcrData] : [...sampleJournals];
let onlineTimer = 0;
let lastAutoLookup = "";
let renderTimer = 0;
let filterCacheDirty = true;
let cachedResults = [];
const MAX_RENDERED_ROWS = 10;
const MAX_SUGGESTIONS = 8;

const els = {
  search: document.querySelector("#journal-search"),
  suggestions: document.querySelector("#journal-suggestions"),
  onlineSearch: document.querySelector("#online-search"),
  status: document.querySelector("#lookup-status"),
  quartile: document.querySelector("#quartile-filter"),
  category: document.querySelector("#category-filter"),
  casCategory: document.querySelector("#cas-category-filter"),
  sort: document.querySelector("#sort-select"),
  body: document.querySelector("#results-body"),
  rowTemplate: document.querySelector("#row-template"),
  count: document.querySelector("#result-count"),
  total: document.querySelector("#metric-total"),
  average: document.querySelector("#metric-average"),
  q1: document.querySelector("#metric-q1"),
  cas: document.querySelector("#metric-cas"),
  bars: document.querySelector("#quartile-bars"),
  empty: document.querySelector("#empty-state"),
  import: document.querySelector("#file-import"),
  pdf: document.querySelector("#pdf-import"),
  reset: document.querySelector("#reset-data"),
  year: document.querySelector("#data-year"),
  tableWrap: document.querySelector(".table-wrap"),
  topScroll: document.querySelector("#top-scroll"),
  topScrollInner: document.querySelector("#top-scroll-inner"),
};

if (bundledJcrData.length) {
  els.year.textContent = "JCR 2024 + 中科院 2025";
  setStatus(`已载入 GitHub 2024 JCR 完整版，并合并 2025 中科院分区：${bundledJcrData.length} 条记录。`, "ok");
}

const fieldAliases = {
  title: ["title", "journal", "journal name", "source", "source title", "期刊", "期刊名称", "刊名"],
  abbr: ["abbr", "abbreviation", "journal abbreviation", "缩写"],
  issn: ["issn", "eissn", "issn/eissn", "issn-l"],
  impactFactor: ["impactfactor", "impact factor", "journal impact factor", "jif", "影响因子", "if"],
  quartile: ["quartile", "jcr quartile", "jcr", "分区", "jcr分区"],
  category: ["category", "jcr category", "subject", "学科", "学科分类"],
  publisher: ["publisher", "出版社"],
};

function journal(title, abbr, issn, impactFactor, quartile, category, publisher, source = "示例 JCR") {
  return { title, abbr, issn, impactFactor, quartile, category, publisher, source };
}

function normalize(value) {
  return String(value ?? "").replace(/^\uFEFF/, "").trim().toLowerCase();
}

function normalizeIssn(value) {
  return normalize(value).replace(/[^0-9x]/g, "");
}

function formatImpact(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number.toFixed(1) : "待导入";
}

function setStatus(message, type = "") {
  els.status.textContent = message;
  els.status.dataset.type = type;
}

function mergeJournal(next) {
  const nextIssn = normalizeIssn(next.issn);
  const nextTitle = normalize(next.title);
  const index = journals.findIndex((item) => {
    const sameIssn = nextIssn && normalizeIssn(item.issn) === nextIssn;
    const sameTitle = nextTitle && normalize(item.title) === nextTitle;
    return sameIssn || sameTitle;
  });

  if (index >= 0) {
    const current = journals[index];
    journals[index] = {
      title: next.title || current.title,
      abbr: next.abbr || current.abbr,
      issn: next.issn || current.issn,
      impactFactor: next.impactFactor || current.impactFactor,
      quartile: next.quartile || current.quartile,
      category: next.category || current.category,
      categories: next.categories || current.categories,
      publisher: next.publisher || current.publisher,
      casQuartile: next.casQuartile || current.casQuartile,
      casCategory: next.casCategory || current.casCategory,
      casTop: next.casTop || current.casTop,
      casOpenAccess: next.casOpenAccess || current.casOpenAccess,
      jifRank: next.jifRank || current.jifRank,
      previousQuartile: next.previousQuartile || current.previousQuartile,
      source: joinSources(current.source, next.source),
    };
  } else {
    journals.push(next);
  }
  filterCacheDirty = true;
}

function joinSources(current, next) {
  const values = new Set(String(current || "").split(" + ").filter(Boolean));
  values.add(next);
  return [...values].join(" + ");
}

function getFilteredJournals() {
  const query = normalize(els.search.value);
  const quartile = els.quartile.value;
  const category = els.category.value;

  let results = journals.filter((item) => {
    const haystack = [
      item.title,
      item.abbr,
      item.issn,
      item.category,
      item.casCategory,
      item.casQuartile,
      item.publisher,
    ]
      .map(normalize)
      .join(" ");
    const categoryValues = getCategoryValues(item);
    const casCategoryValues = getCasCategoryValues(item);
    const matchesQuery = !query || haystack.includes(query);
    const matchesQuartile =
      quartile === "all" ||
      item.quartile === quartile ||
      (quartile === "unknown" && !item.quartile);
    const matchesCategory = category === "all" || categoryValues.includes(category);
    const matchesCasCategory = els.casCategory.value === "all" || casCategoryValues.includes(els.casCategory.value);
    return matchesQuery && matchesQuartile && matchesCategory && matchesCasCategory;
  });

  if (els.sort.value === "impact-desc") {
    results = [...results].sort((a, b) => Number(b.impactFactor || 0) - Number(a.impactFactor || 0));
  } else if (els.sort.value === "impact-asc") {
    results = [...results].sort((a, b) => Number(a.impactFactor || 0) - Number(b.impactFactor || 0));
  } else if (els.sort.value === "title") {
    results = [...results].sort((a, b) => a.title.localeCompare(b.title));
  } else if (query) {
    results = [...results].sort((a, b) => relevanceScore(b, query) - relevanceScore(a, query));
  }

  return results;
}

function relevanceScore(item, query) {
  const title = normalize(item.title);
  const issn = normalize(item.issn);
  if (title === query || issn === query) return 100;
  if (title.startsWith(query) || issn.startsWith(query)) return 80;
  if (title.includes(query)) return 50;
  return 10;
}

function renderRows(results) {
  els.body.innerHTML = "";
  const fragment = document.createDocumentFragment();
  const visibleResults = results.slice(0, MAX_RENDERED_ROWS);

  visibleResults.forEach((item) => {
    const row = els.rowTemplate.content.firstElementChild.cloneNode(true);
    row.querySelector('[data-field="title"]').textContent = item.title;
    row.querySelector('[data-field="abbr"]').textContent = item.abbr || "无缩写";
    row.querySelector('[data-field="issn"]').textContent = item.issn || "-";
    row.querySelector('[data-field="impactFactor"]').textContent = formatImpact(item.impactFactor);
    row.querySelector('[data-field="category"]').textContent = item.category || "-";
    row.querySelector('[data-field="publisher"]').textContent = item.publisher || "-";
    row.querySelector('[data-field="source"]').textContent = item.source || "本地";
    row.querySelector('[data-field="cas"]').innerHTML = renderCasCell(item);

    const quartile = row.querySelector('[data-field="quartile"]');
    quartile.textContent = item.quartile || "未匹配";
    quartile.classList.add(normalize(item.quartile || "unknown"));
    fragment.append(row);
  });

  els.body.append(fragment);
  els.empty.hidden = results.length > 0;
}

function renderStats(results) {
  const total = journals.length;
  const withImpact = journals.filter((item) => Number(item.impactFactor) > 0);
  const average = withImpact.reduce((sum, item) => sum + Number(item.impactFactor), 0) / Math.max(withImpact.length, 1);
  const quartileCounts = ["Q1", "Q2", "Q3", "Q4"].map((quartile) => ({
    quartile,
    count: journals.filter((item) => item.quartile === quartile).length,
  }));

  els.count.textContent =
    results.length > MAX_RENDERED_ROWS
      ? `${results.length} 条结果，已显示前 ${MAX_RENDERED_ROWS} 条`
      : `${results.length} 条结果`;
  els.total.textContent = total;
  els.average.textContent = withImpact.length ? average.toFixed(2) : "-";
  els.q1.textContent = `${Math.round(((quartileCounts[0].count || 0) / Math.max(total, 1)) * 100)}%`;
  els.cas.textContent = `${Math.round((journals.filter((item) => item.casQuartile).length / Math.max(total, 1)) * 100)}%`;

  els.bars.innerHTML = quartileCounts
    .map(({ quartile, count }) => {
      const percent = Math.round((count / Math.max(total, 1)) * 100);
      return `
        <div class="bar-row">
          <span>${quartile}</span>
          <span class="bar-track"><span class="bar-fill" style="width: ${percent}%"></span></span>
          <span>${count}</span>
        </div>
      `;
    })
    .join("");
  syncTopScrollWidth();
}

function renderCategoryOptions() {
  if (!filterCacheDirty) return;
  const currentValue = els.category.value;
  const currentCasValue = els.casCategory.value;
  const categories = [...new Set(journals.flatMap(getCategoryValues).filter(Boolean))].sort();
  const casCategories = [...new Set(journals.flatMap(getCasCategoryValues).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "zh-Hans-CN"),
  );
  els.category.innerHTML = '<option value="all">全部学科</option>';
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    els.category.append(option);
  });
  els.category.value = categories.includes(currentValue) ? currentValue : "all";

  els.casCategory.innerHTML = '<option value="all">全部大类</option>';
  casCategories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    els.casCategory.append(option);
  });
  els.casCategory.value = casCategories.includes(currentCasValue) ? currentCasValue : "all";
  filterCacheDirty = false;
}

function getCategoryValues(item) {
  if (Array.isArray(item.categories) && item.categories.length) return item.categories;
  return String(item.category || "")
    .split(/;|；/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function getCasCategoryValues(item) {
  return String(item.casCategory || "")
    .split(/、|;|；|,|，/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function renderCasCell(item) {
  if (!item.casQuartile && !item.casCategory) return "-";
  const top = item.casTop === "是" ? " Top" : "";
  const oa = item.casOpenAccess === "是" ? " OA" : "";
  const category = item.casCategory ? `<span>${escapeHtml(item.casCategory)}</span>` : "";
  return `<div class="cas-cell"><strong>${escapeHtml(item.casQuartile || "未匹配")}${top}${oa}</strong>${category}</div>`;
}

function renderSuggestions() {
  const query = normalize(els.search.value);
  if (query.length < 2) {
    els.suggestions.hidden = true;
    els.suggestions.innerHTML = "";
    return;
  }

  const seen = new Set();
  const candidates = [];
  for (const item of journals) {
    const title = item.title || "";
    const issn = item.issn || "";
    const haystack = normalize([title, issn, item.category, item.casCategory].join(" "));
    if (!haystack.includes(query)) continue;

    const key = normalize(title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    candidates.push(item);
    if (candidates.length >= MAX_SUGGESTIONS) break;
  }

  els.suggestions.hidden = candidates.length === 0;
  els.suggestions.innerHTML = candidates
    .map((item) => {
      const meta = [
        item.issn,
        item.impactFactor ? `IF ${formatImpact(item.impactFactor)}` : "",
        item.quartile,
        item.casQuartile ? `中科院${item.casQuartile}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `
        <button class="suggestion-item" type="button" data-title="${escapeHtml(item.title)}">
          <strong>${escapeHtml(item.title)}</strong>
          <span>${escapeHtml(meta || item.category || "")}</span>
        </button>
      `;
    })
    .join("");
}

function render() {
  renderCategoryOptions();
  const results = getFilteredJournals();
  cachedResults = results;
  renderSuggestions();
  renderRows(results);
  renderStats(results);
}

function scheduleRender() {
  window.clearTimeout(renderTimer);
  renderTimer = window.setTimeout(render, 120);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

async function searchOpenAlex(options = {}) {
  const query = (options.query || els.search.value).trim();
  if (query.length < 2) {
    setStatus("至少输入 2 个字符后再联网查。", "warn");
    return;
  }

  if (!options.silent) setStatus("正在联网查询 OpenAlex 期刊元数据……");
  if (!options.silent) els.onlineSearch.disabled = true;

  try {
    const url = `${OPENALEX_API}?search=${encodeURIComponent(query)}&filter=type:journal&per-page=${options.limit || 12}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("OpenAlex request failed");
    const data = await response.json();
    const imported = (data.results || []).map(mapOpenAlexSource).filter((item) => item.title);
    imported.forEach(mergeJournal);
    if (!options.silent) {
      setStatus(imported.length ? `已从 OpenAlex 补充 ${imported.length} 条期刊元数据。` : "OpenAlex 没有找到匹配期刊。", imported.length ? "ok" : "warn");
    }
    return imported.length;
  } catch {
    if (!options.silent) setStatus("联网查询失败。可能是当前网络、浏览器跨域或 OpenAlex 临时不可用。", "error");
    return 0;
  } finally {
    if (!options.silent) els.onlineSearch.disabled = false;
    render();
  }
}

function mapOpenAlexSource(source) {
  const title = source.display_name || "";
  const issn = source.issn_l || source.issn?.[0] || "";
  const localMatch = findLocalJcr(title, issn);
  const topic = source.topics?.[0]?.display_name || source.x_concepts?.[0]?.display_name || "";
  return {
    title,
    abbr: source.abbreviated_title || "",
    issn,
    impactFactor: localMatch?.impactFactor || null,
    quartile: localMatch?.quartile || "",
    category: localMatch?.category || topic,
    publisher: source.host_organization_name || localMatch?.publisher || "",
    casQuartile: localMatch?.casQuartile || "",
    casCategory: localMatch?.casCategory || "",
    casTop: localMatch?.casTop || "",
    casOpenAccess: localMatch?.casOpenAccess || "",
    source: "OpenAlex",
  };
}

function findLocalJcr(title, issn) {
  const titleKey = normalize(title);
  const issnKey = normalizeIssn(issn);
  const candidates = [...journals, ...sampleJournals].filter((item) => item.impactFactor || item.quartile);
  return candidates.find((item) => {
    return (issnKey && normalizeIssn(item.issn) === issnKey) || (titleKey && normalize(item.title) === titleKey);
  });
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && quoted && next === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function mapImportedRecord(record) {
  const keys = Object.keys(record);
  const findValue = (field) => {
    const aliases = fieldAliases[field];
    const key = keys.find((candidate) => aliases.includes(normalize(candidate)));
    return key ? record[key] : "";
  };

  return {
    title: findValue("title"),
    abbr: findValue("abbr"),
    issn: findValue("issn"),
    impactFactor: Number.parseFloat(findValue("impactFactor")) || null,
    quartile: String(findValue("quartile")).toUpperCase().match(/Q[1-4]/)?.[0] || "",
    category: findValue("category"),
    publisher: findValue("publisher"),
    source: "导入 JCR",
  };
}

async function importFile(file) {
  const text = await file.text();
  const records = file.name.toLowerCase().endsWith(".json")
    ? JSON.parse(text)
    : csvToObjects(parseCsv(text));

  const imported = records.map(mapImportedRecord).filter((item) => item.title);
  if (!imported.length) {
    alert("没有识别到期刊数据。请确认文件包含期刊名称、影响因子、JCR 分区等字段。");
    return;
  }

  imported.forEach(mergeJournal);
  filterCacheDirty = true;
  els.year.textContent = "已导入 JCR";
  els.search.value = "";
  els.quartile.value = "all";
  els.sort.value = "relevance";
  setStatus(`已导入并合并 ${imported.length} 条 JCR 数据。`, "ok");
  render();
}

function csvToObjects(rows) {
  if (rows.length < 2) return [];
  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((row) =>
    Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])),
  );
}

async function importPdf(file) {
  setStatus("正在读取 PDF，优先寻找 DOI……");
  try {
    const text = await extractPdfText(file);
    const doi = findDoi(text);
    if (!doi) {
      setStatus("PDF 中没有识别到 DOI。可以手动输入期刊名，或换一版带 DOI 的论文 PDF。", "warn");
      return;
    }

    setStatus(`识别到 DOI：${doi}，正在从 Crossref 反查期刊……`);
    const paper = await lookupDoi(doi);
    const title = paper["container-title"]?.[0] || "";
    const issn = paper.ISSN?.[0] || "";
    if (!title) {
      setStatus("Crossref 找到了论文，但没有返回期刊名。", "warn");
      return;
    }

    const localMatch = findLocalJcr(title, issn);
    const item = {
      title,
      abbr: paper["short-container-title"]?.[0] || "",
      issn,
      impactFactor: localMatch?.impactFactor || null,
      quartile: localMatch?.quartile || "",
      category: localMatch?.category || "",
      publisher: paper.publisher || localMatch?.publisher || "",
      source: `PDF + Crossref`,
    };
    mergeJournal(item);
    els.search.value = title;
    setStatus(localMatch ? `已识别期刊：${title}，并匹配到本地 JCR 数据。` : `已识别期刊：${title}。未匹配到本地 IF/JCR，可导入 JCR 表补齐。`, localMatch ? "ok" : "warn");
    render();
  } catch {
    setStatus("PDF 解析或 DOI 查询失败。若浏览器不能访问 CDN/Crossref，请改用手动输入或导入数据。", "error");
  }
}

async function extractPdfText(file) {
  const pdfjsLib = await import(PDFJS_URL);
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageCount = Math.min(pdf.numPages, 6);
  const parts = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => item.str).join(" "));
  }

  return parts.join("\n");
}

function findDoi(text) {
  const match = text.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
  return match ? match[0].replace(/[)\].,;:]+$/, "") : "";
}

async function lookupDoi(doi) {
  const response = await fetch(`${CROSSREF_API}/${encodeURIComponent(doi)}`);
  if (!response.ok) throw new Error("Crossref request failed");
  const data = await response.json();
  return data.message || {};
}

function syncTopScrollWidth() {
  if (!els.tableWrap || !els.topScrollInner) return;
  els.topScrollInner.style.width = `${els.tableWrap.scrollWidth}px`;
}

els.search.addEventListener("input", () => {
  scheduleRender();
  clearTimeout(onlineTimer);
  onlineTimer = window.setTimeout(async () => {
    const query = els.search.value.trim();
    if (query.length >= 3 && normalize(query) !== lastAutoLookup) {
      lastAutoLookup = normalize(query);
      const before = cachedResults.length;
      const found = await searchOpenAlex({ query, silent: true, limit: 8 });
      const after = cachedResults.length;
      if (found && after > before) {
        setStatus(`已自动从 OpenAlex 联想并补充 ${found} 条期刊候选。`, "ok");
      } else if (after === 0) {
        setStatus("本地和 OpenAlex 暂时都没找到。可以试试完整英文刊名或 ISSN。", "warn");
      }
    }
  }, 450);
});
els.suggestions.addEventListener("click", (event) => {
  const button = event.target.closest(".suggestion-item");
  if (!button) return;
  els.search.value = button.dataset.title || "";
  els.suggestions.hidden = true;
  render();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-box")) {
    els.suggestions.hidden = true;
  }
});
els.search.addEventListener("focus", renderSuggestions);
els.onlineSearch.addEventListener("click", searchOpenAlex);
els.quartile.addEventListener("change", render);
els.category.addEventListener("change", render);
els.casCategory.addEventListener("change", render);
els.sort.addEventListener("change", render);
els.import.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) importFile(file).catch(() => alert("文件解析失败，请检查 CSV/JSON 格式。"));
  event.target.value = "";
});
els.pdf.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) importPdf(file);
  event.target.value = "";
});
els.reset.addEventListener("click", () => {
  journals = bundledJcrData.length ? [...bundledJcrData] : [...sampleJournals];
  filterCacheDirty = true;
  els.year.textContent = bundledJcrData.length ? "JCR 2024 + 中科院 2025" : "本地 + 联网";
  els.search.value = "";
  els.quartile.value = "all";
  els.category.value = "all";
  els.casCategory.value = "all";
  els.sort.value = "relevance";
  setStatus(bundledJcrData.length ? `已恢复 GitHub 2024 JCR + 2025 中科院分区数据：${bundledJcrData.length} 条记录。` : "已恢复示例数据。输入时会优先联想本地数据，点击“联网查”可补充开放元数据。", bundledJcrData.length ? "ok" : "");
  render();
});

if (els.tableWrap && els.topScroll) {
  els.topScroll.addEventListener("scroll", () => {
    if (els.tableWrap.scrollLeft !== els.topScroll.scrollLeft) {
      els.tableWrap.scrollLeft = els.topScroll.scrollLeft;
    }
  });
  els.tableWrap.addEventListener("scroll", () => {
    if (els.topScroll.scrollLeft !== els.tableWrap.scrollLeft) {
      els.topScroll.scrollLeft = els.tableWrap.scrollLeft;
    }
  });
  window.addEventListener("resize", syncTopScrollWidth);
}

render();
