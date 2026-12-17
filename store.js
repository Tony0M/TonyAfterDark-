/* TonyAfterDark Phase 1 storefront logic.
 * - Renders the digital shop from window.TONY_PRODUCTS (products.js),
 *   optionally refreshing from Supabase when configured in config.js.
 * - Custom Design Studio inquiry form (Supabase insert when configured,
 *   honest copy/send-it-yourself brief otherwise — never fakes a save).
 * - Drawer nav, floating contact button, lazy images.
 * - GA4 only after consent, and only when a measurement ID is configured.
 */
(function () {
  "use strict";

  var CFG = window.TONY_CONFIG || {};
  var FACEBOOK_URL = CFG.FACEBOOK_URL || "https://www.facebook.com/share/1EPLkCbZsT/";
  var supabaseReady = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  var supabaseBase = supabaseReady ? String(CFG.SUPABASE_URL).replace(/\/+$/, "") : "";

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return "";
    return v === 0 ? "FREE" : "$" + v.toFixed(2);
  }

  /* ---------------- UTM capture ---------------- */
  var utm = {};
  try {
    var savedUtm = sessionStorage.getItem("ta_utm");
    if (savedUtm) utm = JSON.parse(savedUtm) || {};
    var params = new URLSearchParams(window.location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (k) {
      if (params.get(k)) utm[k] = params.get(k);
    });
    if (Object.keys(utm).length) sessionStorage.setItem("ta_utm", JSON.stringify(utm));
  } catch (e) { /* storage unavailable — UTM simply not captured */ }

  /* ---------------- analytics (consent-gated GA4) ---------------- */
  var gaLoaded = false;
  window.taTrack = function (eventName, params) {
    if (!gaLoaded || typeof window.gtag !== "function") return;
    var payload = {};
    Object.keys(utm).forEach(function (k) { payload[k] = utm[k]; });
    if (params) Object.keys(params).forEach(function (k) { payload[k] = params[k]; });
    try { window.gtag("event", eventName, payload); } catch (e) { /* never break the page for analytics */ }
  };

  function loadGa4() {
    if (gaLoaded || !CFG.GA4_MEASUREMENT_ID) return;
    gaLoaded = true;
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(CFG.GA4_MEASUREMENT_ID);
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", CFG.GA4_MEASUREMENT_ID, { send_page_view: false });
    window.taTrack("page_view", { page_location: window.location.href, page_title: document.title });
    watchSections();
  }

  function initConsent() {
    if (!CFG.GA4_MEASUREMENT_ID) return; // no ID -> no banner, no tracking
    var choice = null;
    try { choice = localStorage.getItem("ta_consent"); } catch (e) { /* ignore */ }
    if (choice === "accepted") { loadGa4(); return; }
    if (choice === "declined") return;
    var banner = document.createElement("div");
    banner.className = "ta-consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Analytics consent");
    banner.innerHTML =
      "<p><b>The darkness would like to count its visitors.</b> With your permission we use " +
      "Google Analytics to see which collections people love. No analytics run unless you accept. " +
      'See our <a href="privacy.html">privacy page</a>.</p>' +
      '<div class="ta-consent-actions">' +
      '<button type="button" class="btn btn-fire" data-ta-consent="accepted">Accept</button>' +
      '<button type="button" class="btn btn-ghost" data-ta-consent="declined">Decline</button></div>';
    document.body.appendChild(banner);
    $all("[data-ta-consent]", banner).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var value = btn.getAttribute("data-ta-consent");
        try { localStorage.setItem("ta_consent", value); } catch (e) { /* ignore */ }
        banner.remove();
        if (value === "accepted") loadGa4();
      });
    });
  }

  var sectionsWatched = false;
  function watchSections() {
    if (sectionsWatched || !("IntersectionObserver" in window)) return;
    sectionsWatched = true;
    var seen = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && entry.target.id && !seen[entry.target.id]) {
          seen[entry.target.id] = true;
          window.taTrack("section_view", { section_id: entry.target.id });
        }
      });
    }, { threshold: 0.18 });
    $all("section[id], header[id]").forEach(function (el) { io.observe(el); });
  }

  /* Outbound + buy click tracking (delegated, works for rendered cards). */
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (a.hasAttribute("data-track-buy")) {
      window.taTrack("buy_click", {
        product_slug: a.getAttribute("data-track-buy"),
        product_title: a.getAttribute("data-track-title") || "",
        value: Number(a.getAttribute("data-track-price")) || undefined,
        currency: "USD",
        link_url: href
      });
    } else if (/^https?:\/\//i.test(href) && href.indexOf(window.location.origin) !== 0) {
      window.taTrack("outbound_click", { link_url: href, link_text: (a.textContent || "").trim().slice(0, 80) });
    }
  });

  /* ---------------- drawer nav ---------------- */
  function initDrawer() {
    var btn = $("#taMenuBtn"), drawer = $("#taDrawer"), overlay = $("#taDrawerOverlay");
    if (!btn || !drawer || !overlay) return;
    var closeBtn = $(".ta-drawer-close", drawer);
    function open() {
      drawer.classList.add("open"); overlay.classList.add("open");
      drawer.removeAttribute("aria-hidden");
      btn.setAttribute("aria-expanded", "true");
      document.body.style.overflow = "hidden";
      if (closeBtn) closeBtn.focus();
    }
    function close(returnFocus) {
      drawer.classList.remove("open"); overlay.classList.remove("open");
      drawer.setAttribute("aria-hidden", "true");
      btn.setAttribute("aria-expanded", "false");
      document.body.style.overflow = "";
      if (returnFocus) btn.focus();
    }
    btn.addEventListener("click", function () {
      if (drawer.classList.contains("open")) close(true); else open();
    });
    overlay.addEventListener("click", function () { close(true); });
    if (closeBtn) closeBtn.addEventListener("click", function () { close(true); });
    $all("a", drawer).forEach(function (a) {
      a.addEventListener("click", function () { close(false); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && drawer.classList.contains("open")) close(true);
    });
  }

  /* ---------------- lazy images / alt safety ---------------- */
  function initImages() {
    $all("img").forEach(function (img) {
      if (!img.hasAttribute("alt")) img.setAttribute("alt", "TonyAfterDark dark artwork");
      var keepEager = img.classList.contains("brand-logo") ||
        img.getAttribute("fetchpriority") === "high" ||
        img.closest(".hero");
      if (!keepEager && !img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
      if (!img.hasAttribute("decoding")) img.setAttribute("decoding", "async");
    });
  }

  /* ---------------- artwork reuse pool ----------------
   * Cards reuse artwork already embedded in this page: build a pool of the
   * existing data-URI images keyed by their alt text, then match each
   * product's image_keywords against those alts. Unmatched products get an
   * elegant gradient panel — never a broken image. */
  var artPool = null;
  function buildArtPool() {
    if (artPool) return artPool;
    var bySrc = {};
    $all("img").forEach(function (img) {
      var src = img.getAttribute("src") || "";
      if (src.indexOf("data:image") !== 0) return;
      if (img.classList.contains("brand-logo") || img.classList.contains("footer-logo") ||
          img.classList.contains("cta-logo") || img.classList.contains("cta-bg")) return;
      if (img.id === "lbImg" || img.id === "mirrorImg" || img.id === "oracleImg") return;
      var w = Number(img.getAttribute("width")) || 0;
      if (w && w < 200) return;
      var alt = (img.getAttribute("alt") || "").trim();
      if (!bySrc[src] || alt.length > bySrc[src].alt.length) bySrc[src] = { src: src, alt: alt };
    });
    artPool = Object.keys(bySrc).map(function (k) { return bySrc[k]; });
    return artPool;
  }

  function pickArtwork(product, usedSrcs) {
    if (product.image_url) return { src: product.image_url, alt: product.title };
    var pool = buildArtPool();
    var keywords = (product.image_keywords || []).map(function (k) { return String(k).toLowerCase(); });
    var best = null, bestScore = 0;
    pool.forEach(function (item) {
      var alt = item.alt.toLowerCase();
      if (!alt) return;
      var score = 0;
      keywords.forEach(function (kw, i) {
        if (kw && alt.indexOf(kw) !== -1) score += (keywords.length - i) * 10 + kw.length;
      });
      if (score > 0 && usedSrcs[item.src]) score -= 1000; // prefer fresh art per card
      if (score > bestScore) { bestScore = score; best = item; }
    });
    if (best && bestScore > 0) { usedSrcs[best.src] = true; return best; }
    return null;
  }

  /* ---------------- shop ---------------- */
  var products = Array.isArray(window.TONY_PRODUCTS) ? window.TONY_PRODUCTS.slice() : [];

  function normalizeProduct(p, i) {
    if (!p || !(p.title || p.name)) return null;
    var price = Number(p.price_usd != null ? p.price_usd : p.price);
    var buy = p.buy_url || p.gumroad_url || p.url || "";
    if (!isFinite(price) || !buy) return null;
    var colors = Array.isArray(p.colors) ? p.colors :
      (typeof p.colors === "string" && p.colors ? p.colors.split(",").map(function (c) { return c.trim(); }) : []);
    return {
      id: p.id != null ? p.id : i + 1,
      slug: p.slug || ("product-" + (i + 1)),
      title: p.title || p.name,
      description: p.description || "",
      category: p.category || "Digital Art",
      type: p.type || "Digital Download",
      style: p.style || "",
      character: p.character || "",
      colors: colors,
      price_usd: price,
      format: p.format || "Digital download",
      resolution: p.resolution || "See product page for full specs",
      license: p.license || "Personal use",
      customizable: !!p.customizable,
      custom_note: p.custom_note || "",
      buy_url: buy,
      image_url: p.image_url || "",
      image_keywords: Array.isArray(p.image_keywords) ? p.image_keywords : []
    };
  }

  function fetchSupabaseProducts() {
    if (!supabaseReady || !window.fetch) return Promise.resolve(null);
    var controller = ("AbortController" in window) ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 4000) : null;
    return fetch(supabaseBase + "/rest/v1/products?select=*&published=eq.true&order=sort_order.asc,created_at.desc", {
      headers: {
        "apikey": CFG.SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + CFG.SUPABASE_ANON_KEY
      },
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) return null;
      return res.json();
    }).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) return null;
      var mapped = rows.map(normalizeProduct).filter(Boolean);
      return mapped.length ? mapped : null;
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return null; // any failure -> fall back to products.js
    });
  }

  function uniqueValues(list, getter) {
    var seen = {}, out = [];
    list.forEach(function (p) {
      var vals = getter(p);
      (Array.isArray(vals) ? vals : [vals]).forEach(function (v) {
        if (v && !seen[v]) { seen[v] = true; out.push(v); }
      });
    });
    return out.sort();
  }

  function fillSelect(sel, values, allLabel) {
    if (!sel) return;
    var current = sel.value;
    sel.innerHTML = '<option value="">' + esc(allLabel) + "</option>" +
      values.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + "</option>"; }).join("");
    if (values.indexOf(current) !== -1) sel.value = current;
  }

  var productViewObserver = null;
  function observeProductViews() {
    if (!("IntersectionObserver" in window)) return;
    if (productViewObserver) productViewObserver.disconnect();
    var seen = {};
    productViewObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var slug = entry.target.getAttribute("data-product-slug");
        if (slug && !seen[slug]) {
          seen[slug] = true;
          window.taTrack("product_view", { product_slug: slug });
        }
        productViewObserver.unobserve(entry.target);
      });
    }, { threshold: 0.35 });
    $all(".ta-card[data-product-slug]").forEach(function (card) { productViewObserver.observe(card); });
  }

  function cardHtml(p, usedSrcs) {
    var art = pickArtwork(p, usedSrcs);
    var artHtml = art
      ? '<img loading="lazy" decoding="async" src="' + esc(art.src) + '" alt="' + esc(art.alt || p.title) + '">'
      : '<div class="ta-card-fallback" aria-hidden="true"><span class="ta-initial">' +
        esc((p.title || "T").trim().charAt(0).toUpperCase()) + '</span>' +
        '<span class="ta-fallback-title">' + esc(p.title) + "</span></div>";
    var chips = [p.category, p.type].filter(Boolean).map(function (c) {
      return '<span class="ta-chip">' + esc(c) + "</span>";
    }).join("");
    if (p.style) chips += '<span class="ta-chip">' + esc(p.style) + "</span>";
    var specs =
      "<li><b>Format:</b> " + esc(p.format) + "</li>" +
      "<li><b>Size / pages:</b> " + esc(p.resolution) + "</li>" +
      "<li><b>License:</b> " + esc(p.license) + "</li>" +
      "<li><b>Customizable:</b> " + (p.customizable ? "Yes — custom version via the studio" : "No") + "</li>" +
      (p.colors && p.colors.length ? "<li><b>Colors:</b> " + esc(p.colors.join(", ")) + "</li>" : "");
    return '<article class="ta-card" data-product-slug="' + esc(p.slug) + '">' +
      '<div class="ta-card-art">' + artHtml +
      '<span class="ta-digital-badge">Digital file</span>' +
      '<span class="ta-price-badge">' + esc(money(p.price_usd)) + (Number(p.price_usd) === 0 ? "" : " USD") + "</span></div>" +
      '<div class="ta-card-body"><h3>' + esc(p.title) + "</h3>" +
      '<div class="ta-chips">' + chips + "</div>" +
      '<p class="ta-card-desc">' + esc(p.description) + "</p>" +
      '<ul class="ta-specs">' + specs + "</ul>" +
      (p.customizable && p.custom_note ? '<p class="ta-custom-note">' + esc(p.custom_note) + "</p>" : "") +
      '<div class="ta-card-foot">' +
      '<a class="btn btn-fire ta-buy" href="' + esc(p.buy_url) + '" target="_blank" rel="noopener" ' +
      'data-track-buy="' + esc(p.slug) + '" data-track-title="' + esc(p.title) + '" ' +
      'data-track-price="' + esc(p.price_usd) + '">Buy on Gumroad — ' + esc(money(p.price_usd)) + "</a>" +
      '<p class="ta-buy-note">Instant digital download · No shipping · Secure checkout on Gumroad</p>' +
      "</div></div></article>";
  }

  function initShop() {
    var grid = $("#shopGrid");
    if (!grid) return;
    var search = $("#shopSearch"), cat = $("#shopCategory"), type = $("#shopType"),
        styleSel = $("#shopStyle"), color = $("#shopColor"), sort = $("#shopSort"),
        count = $("#shopCount"), clearBtn = $("#shopClear");

    function refreshFilterOptions() {
      fillSelect(cat, uniqueValues(products, function (p) { return p.category; }), "All categories");
      fillSelect(type, uniqueValues(products, function (p) { return p.type; }), "All types");
      fillSelect(styleSel, uniqueValues(products, function (p) { return [p.style, p.character]; }), "All styles & characters");
      fillSelect(color, uniqueValues(products, function (p) { return p.colors || []; }), "All colors");
    }

    function render() {
      var q = search ? search.value.trim().toLowerCase() : "";
      var list = products.filter(function (p) {
        if (cat && cat.value && p.category !== cat.value) return false;
        if (type && type.value && p.type !== type.value) return false;
        if (styleSel && styleSel.value && p.style !== styleSel.value && p.character !== styleSel.value) return false;
        if (color && color.value && (p.colors || []).indexOf(color.value) === -1) return false;
        if (q) {
          var hay = [p.title, p.description, p.category, p.type, p.style, p.character,
                     (p.colors || []).join(" ")].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });
      var sortVal = sort ? sort.value : "featured";
      if (sortVal === "price-asc") list.sort(function (a, b) { return a.price_usd - b.price_usd; });
      else if (sortVal === "price-desc") list.sort(function (a, b) { return b.price_usd - a.price_usd; });
      else if (sortVal === "title") list.sort(function (a, b) { return a.title.localeCompare(b.title); });

      if (count) {
        count.textContent = list.length === products.length
          ? "Showing all " + list.length + " digital products · Prices in USD"
          : "Showing " + list.length + " of " + products.length + " digital products · Prices in USD";
      }
      if (!list.length) {
        grid.innerHTML = '<div class="ta-empty"><h3>The darkness is empty here</h3>' +
          "<p>No digital product matches those filters yet. Clear them and the whole court returns.</p></div>";
        return;
      }
      var usedSrcs = {};
      grid.innerHTML = list.map(function (p) { return cardHtml(p, usedSrcs); }).join("");
      observeProductViews();
    }

    [search, cat, type, styleSel, color, sort].forEach(function (el) {
      if (!el) return;
      el.addEventListener(el === search ? "input" : "change", render);
    });
    if (clearBtn) clearBtn.addEventListener("click", function () {
      [search, cat, type, styleSel, color].forEach(function (el) { if (el) el.value = ""; });
      if (sort) sort.value = "featured";
      render();
    });

    refreshFilterOptions();
    render();

    fetchSupabaseProducts().then(function (remote) {
      if (remote && remote.length) {
        // Remote (admin-managed) rows win; local products.js items that are
        // not in the remote list yet are appended so new releases still show.
        var seen = {};
        remote.forEach(function (p) { seen[p.buy_url] = true; seen[p.slug] = true; });
        var localOnly = products.filter(function (p) {
          var n = normalizeProduct(p);
          return n && !seen[n.buy_url] && !seen[n.slug];
        }).map(normalizeProduct);
        products = remote.concat(localOnly);
        refreshFilterOptions();
        render();
      }
    });
  }

  /* ---------------- custom design studio ---------------- */
  function makeReference() {
    var d = new Date();
    var ymd = d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, "0") +
      String(d.getDate()).padStart(2, "0");
    var chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", suffix = "";
    for (var i = 0; i < 4; i++) suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    return "TA-" + ymd + "-" + suffix;
  }

  function copyText(text, done) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(true); } catch (e) { done(false); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    } else fallback();
  }

  function initCustomForm() {
    var form = $("#customForm");
    if (!form) return;
    var result = $("#customResult");
    var fileInput = $("#cfReferenceImage");
    var preview = $("#cfPreview");
    var previewImg = $("#cfPreviewImg");
    var previewCaption = $("#cfPreviewCaption");

    if (fileInput) {
      fileInput.addEventListener("change", function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file || !preview || !previewImg) return;
        if (file.type.indexOf("image/") !== 0) {
          preview.style.display = "none";
          return;
        }
        var url = URL.createObjectURL(file);
        previewImg.src = url;
        previewImg.alt = "Your reference image preview";
        if (previewCaption) previewCaption.textContent = file.name;
        preview.style.display = "block";
      });
    }

    function fieldValue(id) {
      var el = document.getElementById(id);
      return el ? el.value.trim() : "";
    }
    function setError(id, message) {
      var el = document.getElementById(id);
      if (!el) return;
      var wrap = el.closest(".ta-field");
      var err = wrap ? $(".ta-error", wrap) : null;
      if (wrap) wrap.classList.toggle("ta-invalid", !!message);
      if (err) err.textContent = message || "";
      if (message) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
    }

    function validate(data) {
      var firstBad = null;
      function check(id, ok, message) {
        setError(id, ok ? "" : message);
        if (!ok && !firstBad) firstBad = document.getElementById(id);
        return ok;
      }
      var valid = true;
      valid = check("cfName", data.name.length >= 2, "Please tell us your name.") && valid;
      valid = check("cfEmail", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email),
        "Please enter a valid email so Tony can reply.") && valid;
      valid = check("cfCategory", !!data.category, "Please choose what you want designed.") && valid;
      valid = check("cfIdea", data.idea.length >= 10,
        "Describe your idea in a little more detail (at least 10 characters).") && valid;
      if (firstBad) firstBad.focus();
      return valid;
    }

    function composeBrief(reference, data) {
      var lines = [
        "TonyAfterDark — Custom Design Request",
        "Reference: " + reference,
        "",
        "Name: " + data.name,
        "Email: " + data.email,
        "Category: " + data.category,
        "Idea: " + data.idea
      ];
      if (data.colors_style) lines.push("Colors / style: " + data.colors_style);
      if (data.intended_use) lines.push("Intended use: " + data.intended_use);
      if (data.file_format) lines.push("File format: " + data.file_format);
      if (data.dimensions_model) lines.push("Dimensions / model: " + data.dimensions_model);
      if (data.budget_range) lines.push("Budget (USD): " + data.budget_range);
      if (data.deadline) lines.push("Deadline: " + data.deadline);
      if (data.notes) lines.push("Notes: " + data.notes);
      lines.push("", "I understand this is a digital design file only — no physical item will be shipped.");
      return lines.join("\n");
    }

    function showResult(kind, reference, data, extraNote) {
      if (!result) return;
      var brief = composeBrief(reference, data);
      var actions = '<button type="button" class="btn btn-ghost" id="cfCopyBrief">Copy brief</button>' +
        '<a class="btn btn-fire" href="' + esc(FACEBOOK_URL) + '" target="_blank" rel="noopener">Send via Facebook</a>';
      if (CFG.CONTACT_EMAIL) {
        actions += '<a class="btn btn-ghost" href="mailto:' + esc(CFG.CONTACT_EMAIL) +
          "?subject=" + encodeURIComponent("Custom design request " + reference) +
          "&body=" + encodeURIComponent(brief) + '">Send by email</a>';
      }
      if (CFG.WHATSAPP_NUMBER) {
        actions += '<a class="btn btn-ghost" href="https://wa.me/' +
          esc(String(CFG.WHATSAPP_NUMBER).replace(/\D/g, "")) +
          "?text=" + encodeURIComponent(brief) + '" target="_blank" rel="noopener">Send via WhatsApp</a>';
      }
      if (kind === "saved") {
        result.className = "ta-result show ta-result-success";
        result.innerHTML = "<h3>Your idea has entered the darkness ✦</h3>" +
          '<p>Request saved. Your reference is <span class="ta-ref">' + esc(reference) + "</span> — " +
          "keep it safe and mention it in any message. Tony will reply to <b>" + esc(data.email) + "</b>.</p>" +
          (extraNote ? "<p>" + esc(extraNote) + "</p>" : "") +
          '<div class="ta-result-actions">' + actions + "</div>";
      } else {
        result.className = "ta-result show ta-result-manual";
        result.innerHTML = "<h3>One last step — send your brief to Tony</h3>" +
          "<p>" + esc(extraNote ||
            "Online saving is not connected yet, so nothing was stored on this website. " +
            "Copy your brief below and send it to Tony — your reference is ") +
          '<span class="ta-ref">' + esc(reference) + "</span>.</p>" +
          '<pre class="ta-brief">' + esc(brief) + "</pre>" +
          '<div class="ta-result-actions">' + actions + "</div>" +
          '<p id="cfCopyStatus" aria-live="polite"></p>';
      }
      var copyBtn = $("#cfCopyBrief", result);
      if (copyBtn) copyBtn.addEventListener("click", function () {
        copyText(brief, function (ok) {
          var status = $("#cfCopyStatus", result);
          copyBtn.textContent = ok ? "Copied ✦" : "Copy failed — select the text above";
          if (status) status.textContent = ok ? "Brief copied. Paste it into your message to Tony." : "";
        });
      });
      result.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function uploadReference(reference, file) {
      if (!supabaseReady || !file) return Promise.resolve(null);
      var safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
      var path = "inquiries/" + reference + "/" + safeName;
      return fetch(supabaseBase + "/storage/v1/object/inquiry-references/" + path, {
        method: "POST",
        headers: {
          "apikey": CFG.SUPABASE_ANON_KEY,
          "Authorization": "Bearer " + CFG.SUPABASE_ANON_KEY,
          "Content-Type": file.type || "application/octet-stream",
          "x-upsert": "false"
        },
        body: file
      }).then(function (res) { return res.ok ? path : null; })
        .catch(function () { return null; });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var honeypot = $("#cfWebsite");
      if (honeypot && honeypot.value) return; // bot trap — silently drop

      var data = {
        name: fieldValue("cfName"),
        email: fieldValue("cfEmail"),
        category: fieldValue("cfCategory"),
        idea: fieldValue("cfIdea"),
        colors_style: fieldValue("cfColorsStyle"),
        intended_use: fieldValue("cfIntendedUse"),
        file_format: fieldValue("cfFileFormat"),
        dimensions_model: fieldValue("cfDimensionsModel"),
        budget_range: fieldValue("cfBudget"),
        deadline: fieldValue("cfDeadline"),
        notes: fieldValue("cfNotes")
      };
      if (!validate(data)) return;

      var reference = makeReference();
      var file = fileInput && fileInput.files && fileInput.files[0];
      var submitBtn = $("#cfSubmit");
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Sending into the darkness…"; }

      function finish(kind, note) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Send my idea ✦"; }
        window.taTrack("custom_inquiry_submit", {
          category: data.category,
          budget_range: data.budget_range || undefined,
          saved_online: kind === "saved"
        });
        showResult(kind, reference, data, note);
      }

      if (!supabaseReady) {
        finish("manual", file
          ? "Online saving is not connected yet, so nothing was stored on this website and your reference image was not uploaded. Copy your brief below, send it to Tony, and attach your reference image in the same message. Your reference is "
          : "");
        return;
      }

      uploadReference(reference, file).then(function (uploadedPath) {
        var notes = data.notes;
        var payload = {
          reference: reference,
          name: data.name,
          email: data.email,
          category: data.category,
          idea: data.idea,
          colors_style: data.colors_style || null,
          intended_use: data.intended_use || null,
          file_format: data.file_format || null,
          dimensions_model: data.dimensions_model || null,
          budget_range: data.budget_range || null,
          deadline: data.deadline || null,
          notes: notes || null,
          reference_path: uploadedPath || null,
          utm: Object.keys(utm).length ? utm : null,
          source_page: window.location.href,
          status: "new"
        };
        return fetch(supabaseBase + "/rest/v1/inquiries", {
          method: "POST",
          headers: {
            "apikey": CFG.SUPABASE_ANON_KEY,
            "Authorization": "Bearer " + CFG.SUPABASE_ANON_KEY,
            "Content-Type": "application/json",
            "Prefer": "return=minimal"
          },
          body: JSON.stringify(payload)
        }).then(function (res) {
          if (res.status === 201) {
            finish("saved", file && !uploadedPath
              ? "Your reference image could not be uploaded — please attach it when you message Tony."
              : "");
          } else {
            finish("manual",
              "Your request could not be saved online just now, so nothing was stored. " +
              "Copy your brief below and send it to Tony instead — your reference is ");
          }
        });
      }).catch(function () {
        finish("manual",
          "Your request could not be saved online just now, so nothing was stored. " +
          "Copy your brief below and send it to Tony instead — your reference is ");
      });
    });

    ["cfName", "cfEmail", "cfCategory", "cfIdea"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener("input", function () { setError(id, ""); });
      if (el) el.addEventListener("change", function () { setError(id, ""); });
    });
  }

  /* ---------------- floating contact + footer year ---------------- */
  function initFloatingContact() {
    if ($(".ta-float-contact")) return;
    var a = document.createElement("a");
    a.className = "ta-float-contact";
    if (CFG.WHATSAPP_NUMBER) {
      a.href = "https://wa.me/" + String(CFG.WHATSAPP_NUMBER).replace(/\D/g, "");
      a.textContent = "✦ WhatsApp Tony";
      a.setAttribute("aria-label", "Message TonyAfterDark on WhatsApp");
    } else {
      a.href = FACEBOOK_URL;
      a.textContent = "✦ Message Tony";
      a.setAttribute("aria-label", "Message TonyAfterDark on Facebook");
    }
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
  }

  function initYear() {
    var el = $("#taYear");
    if (el) el.textContent = String(new Date().getFullYear());
  }

  function init() {
    initDrawer();
    initImages();
    initShop();
    initCustomForm();
    initFloatingContact();
    initYear();
    initConsent();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
