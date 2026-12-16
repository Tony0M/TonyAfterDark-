/*
 * TonyAfterDark — Admin dashboard
 * Real data only. If Supabase / GA4 are not configured in config.js,
 * this page says so honestly and shows setup steps. It never invents
 * visitors, orders, inquiries, or revenue.
 * All user content is rendered with textContent / DOM methods
 * (never innerHTML), so inquiry text cannot inject markup.
 */
(function () {
  "use strict";

  var cfg = window.TONY_CONFIG || {};
  var app = document.getElementById("app");
  var connPill = document.getElementById("conn-pill");
  var signoutBtn = document.getElementById("signout-btn");
  var modalBack = document.getElementById("modal-back");
  var modal = document.getElementById("modal");

  var configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  var sb = null;
  var state = {
    user: null,
    tab: "overview",
    inquiries: [],
    products: [],
    settings: {},
    inquiryFilter: "all",
    website: null, // {state, ms, detail, checkedAt}
    analytics: null, // last ga-report result or {error}
    analyticsLoading: false,
    loadError: "",
  };

  var STATUSES = ["new", "pending", "in_progress", "completed", "cancelled"];

  /* ---------- DOM helpers (no innerHTML with user data) ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function card(title) {
    var c = el("section", "card");
    if (title) c.appendChild(el("h2", null, title));
    return c;
  }
  function pill(text, kind) { return el("span", "pill" + (kind ? " " + kind : ""), text); }
  function btn(text, cls, onClick) {
    var b = el("button", "btn" + (cls ? " " + cls : ""), text);
    b.type = "button";
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function field(labelText, input) {
    var wrap = el("div");
    var lab = el("label", null, labelText);
    wrap.appendChild(lab);
    wrap.appendChild(input);
    return wrap;
  }
  function input(type, value, placeholder) {
    var i = document.createElement("input");
    i.type = type || "text";
    if (value !== undefined && value !== null) i.value = value;
    if (placeholder) i.placeholder = placeholder;
    return i;
  }
  function textarea(value) {
    var t = document.createElement("textarea");
    if (value) t.value = value;
    return t;
  }
  function selectEl(options, value) {
    var s = document.createElement("select");
    options.forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = o.value;
      opt.textContent = o.label;
      if (o.value === value) opt.selected = true;
      s.appendChild(opt);
    });
    return s;
  }
  function money(v) {
    if (v === null || v === undefined || v === "") return "—";
    var n = Number(v);
    return isNaN(n) ? "—" : "$" + n.toFixed(2);
  }
  function fmtDate(v) {
    if (!v) return "—";
    var d = new Date(v);
    return isNaN(d.getTime()) ? String(v) : d.toLocaleString();
  }
  function statusLabel(s) {
    return { new: "New", pending: "Pending", in_progress: "In progress",
             completed: "Completed", cancelled: "Cancelled" }[s] || s || "—";
  }
  function openModal(node) {
    clear(modal);
    modal.appendChild(node);
    modalBack.classList.remove("hidden");
  }
  function closeModal() { modalBack.classList.add("hidden"); clear(modal); }
  modalBack.addEventListener("click", function (e) { if (e.target === modalBack) closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });

  function setConn(text, kind) {
    connPill.textContent = text;
    connPill.className = "pill" + (kind ? " " + kind : "");
  }

  /* ---------- Website status (honest, browser-side check) ---------- */
  function checkWebsite() {
    var started = performance.now();
    function done(result) {
      result.ms = Math.round(performance.now() - started);
      result.checkedAt = new Date();
      state.website = result;
      return result;
    }
    // 1) Same-origin index.html: a real HTTP status we can trust.
    return fetch("index.html", { cache: "no-store" })
      .then(function (r) {
        if (r.ok) return done({ state: "ONLINE", detail: "index.html answered HTTP " + r.status + " from this browser." });
        return trySiteUrl(done, "index.html answered HTTP " + r.status + ".");
      })
      .catch(function () { return trySiteUrl(done, "Same-origin check failed (offline, file://, or not hosted together)."); });
  }
  function trySiteUrl(done, note) {
    if (!cfg.SITE_URL) return Promise.resolve(done({ state: "UNKNOWN", detail: note + " No SITE_URL in config.js." }));
    // no-cors gives an opaque response: it proves reachability, not HTTP status.
    return fetch(cfg.SITE_URL, { mode: "no-cors", cache: "no-store" })
      .then(function () {
        return done({ state: "REACHABLE", detail: note + " " + cfg.SITE_URL + " responded, but cross-origin rules hide its exact HTTP status from this browser." });
      })
      .catch(function () {
        return done({ state: "UNKNOWN", detail: note + " Could not reach " + cfg.SITE_URL + " from this browser. That can also mean this device is offline." });
      });
  }
  function websiteCard(onRecheck) {
    var c = card("Website status");
    var w = state.website;
    if (!w) {
      c.appendChild(el("p", "muted", "Checking the website from this browser…"));
    } else {
      var kind = w.state === "ONLINE" ? "ok" : (w.state === "REACHABLE" ? "warn" : "bad");
      var row = el("div", "row");
      row.appendChild(pill(w.state, kind));
      row.appendChild(el("span", null, w.ms + " ms"));
      row.appendChild(el("span", "muted small", "Last checked " + w.checkedAt.toLocaleTimeString()));
      c.appendChild(row);
      c.appendChild(el("p", "muted small", w.detail));
      c.appendChild(el("p", "muted small",
        "This is a check from your browser right now, not 24/7 monitoring. " +
        "For real uptime alerts use the GitHub uptime workflow and UptimeRobot (see setup guide)."));
    }
    if (onRecheck) c.appendChild(btn("Check again", "", onRecheck));
    return c;
  }

  /* ---------- Not configured state ---------- */
  function renderSetup() {
    setConn("Supabase not connected", "warn");
    signoutBtn.classList.add("hidden");
    clear(app);

    var c = card("Admin is not connected yet");
    c.appendChild(el("p", null,
      "This dashboard is real, but it has no database to talk to yet. " +
      "SUPABASE_URL and SUPABASE_ANON_KEY are empty in config.js, so there is " +
      "no login and no data to show. Nothing here is faked."));
    var steps = el("ol", "steps");
    [
      "Create a free Supabase project (supabase.com).",
      "In Supabase: SQL Editor → paste supabase/schema.sql → Run.",
      "In Supabase: Authentication → Users → Add user (Tony's email + a strong password).",
      "Run the small “make me admin” SQL at the end of schema.sql with that email.",
      "In Supabase: Project Settings → API → copy the Project URL and the anon public key.",
      "Paste them into config.js as SUPABASE_URL and SUPABASE_ANON_KEY, then reload this page.",
      "For visitor analytics, create a GA4 property and paste its measurement ID (G-…) into config.js. Steps are in the guide.",
    ].forEach(function (s) { steps.appendChild(el("li", null, s)); });
    c.appendChild(steps);
    var row = el("div", "row");
    var guide = el("a", "btn gold", "Open the step-by-step setup guide");
    guide.href = "supabase/README-SETUP.md";
    guide.style.textDecoration = "none";
    row.appendChild(guide);
    c.appendChild(row);
    c.appendChild(el("p", "muted small",
      "Security: only the anon key goes in config.js. Never put the service_role key " +
      "or any Google private key in the website files."));
    app.appendChild(c);

    app.appendChild(websiteCard(function () {
      state.website = null; renderSetup();
      checkWebsite().then(renderSetup);
    }));

    var a = card("Analytics");
    if (cfg.GA4_MEASUREMENT_ID) {
      a.appendChild(el("p", null,
        "GA4 measurement ID is set (" + cfg.GA4_MEASUREMENT_ID + "), so the public site can " +
        "collect analytics after visitor consent. Numbers appear here only after Supabase and " +
        "the ga-report Edge Function are connected — see the setup guide."));
    } else {
      a.appendChild(el("p", null,
        "Analytics is not connected: GA4_MEASUREMENT_ID is empty in config.js. " +
        "No visitor numbers exist yet, so none are shown."));
      a.appendChild(el("p", "muted small",
        "Create a Google Analytics 4 property + Web data stream, then paste the " +
        "measurement ID (G-…) into config.js. Full steps: supabase/README-SETUP.md."));
    }
    app.appendChild(a);
  }

  /* ---------- Login / access control ---------- */
  function renderLogin(message) {
    setConn("Supabase connected — signed out", "warn");
    signoutBtn.classList.add("hidden");
    clear(app);
    var box = el("div", "login-box");
    var c = card("Admin sign in");
    c.appendChild(el("p", "muted small",
      "Sign in with the Supabase Auth user created in the setup guide. " +
      "Only accounts with role “admin” in the profiles table can enter."));
    if (message) { var e = el("div", "error", message); c.appendChild(e); }
    var email = input("email", "", "you@example.com");
    email.autocomplete = "username";
    var pass = input("password", "", "Password");
    pass.autocomplete = "current-password";
    c.appendChild(field("Email", email));
    c.appendChild(field("Password", pass));
    var row = el("div", "row");
    row.style.marginTop = "18px";
    var submit = btn("Sign in", "gold", function () {
      submit.disabled = true;
      submit.textContent = "Signing in…";
      sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value })
        .then(function (res) {
          if (res.error) renderLogin("Sign in failed: " + res.error.message);
          else verifyAdmin(res.data.user);
        })
        .catch(function (err) { renderLogin("Sign in failed: " + err.message); });
    });
    row.appendChild(submit);
    c.appendChild(row);
    pass.addEventListener("keydown", function (ev) { if (ev.key === "Enter") submit.click(); });
    box.appendChild(c);
    app.appendChild(box);
    app.appendChild(websiteCard(function () {
      state.website = null; renderLogin(message);
      checkWebsite().then(function () { if (!state.user) renderLogin(message); });
    }));
  }

  function renderDenied(user, reason) {
    setConn("Signed in — not an admin", "bad");
    signoutBtn.classList.remove("hidden");
    clear(app);
    var c = card("Access denied");
    c.appendChild(el("p", null,
      "You are signed in as " + (user && user.email ? user.email : "an unknown user") +
      ", but this account is not an admin. " + reason));
    c.appendChild(el("p", "muted small",
      "Fix: in Supabase SQL Editor, run the “make me admin” SQL from the end of " +
      "supabase/schema.sql with this email, then sign in again."));
    c.appendChild(btn("Sign out", "danger", signOut));
    app.appendChild(c);
  }

  function signOut() {
    if (!sb) return;
    sb.auth.signOut().then(function () {
      state.user = null;
      state.inquiries = []; state.products = []; state.settings = {};
      renderLogin("");
    });
  }
  signoutBtn.addEventListener("click", signOut);

  function verifyAdmin(user) {
    if (!user) { renderLogin(""); return; }
    sb.from("profiles").select("id,email,role").eq("id", user.id).maybeSingle()
      .then(function (res) {
        if (res.error) { renderDenied(user, "Could not read your profile: " + res.error.message); return; }
        if (!res.data) { renderDenied(user, "No profiles row exists for this account yet."); return; }
        if (res.data.role !== "admin") { renderDenied(user, "Your role is “" + res.data.role + "”, not “admin”."); return; }
        state.user = user;
        setConn("Admin: " + (user.email || ""), "ok");
        signoutBtn.classList.remove("hidden");
        loadAll().then(renderDashboard);
        checkWebsite().then(function () { if (state.user) renderDashboard(); });
      })
      .catch(function (err) { renderDenied(user, err.message); });
  }

  function loadAll() {
    state.loadError = "";
    return Promise.all([
      sb.from("inquiries").select("*").order("created_at", { ascending: false }).limit(500),
      sb.from("products").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
      sb.from("site_settings").select("*"),
    ]).then(function (results) {
      var errs = [];
      if (results[0].error) errs.push("Inquiries: " + results[0].error.message);
      else state.inquiries = results[0].data || [];
      if (results[1].error) errs.push("Products: " + results[1].error.message);
      else state.products = results[1].data || [];
      if (results[2].error) errs.push("Settings: " + results[2].error.message);
      else {
        state.settings = {};
        (results[2].data || []).forEach(function (r) { state.settings[r.key] = r.value || {}; });
      }
      state.loadError = errs.join("  ");
    }).catch(function (err) { state.loadError = err.message; });
  }

  /* ---------- Dashboard shell ---------- */
  function renderDashboard() {
    if (!state.user) return;
    clear(app);
    if (state.loadError) app.appendChild(el("div", "error", "Some data could not load. " + state.loadError));

    var nav = el("nav", "tabs");
    [["overview", "Overview"], ["inquiries", "Inquiries"], ["products", "Products"],
     ["settings", "Settings"], ["analytics", "Analytics"]].forEach(function (t) {
      var b = btn(t[1], state.tab === t[0] ? "active" : "", function () {
        state.tab = t[0]; renderDashboard();
      });
      if (state.tab === t[0]) b.className = "active";
      nav.appendChild(b);
    });
    var refresh = btn("Refresh data", "", function () { loadAll().then(renderDashboard); });
    nav.appendChild(el("span", "spacer"));
    nav.appendChild(refresh);
    app.appendChild(nav);

    if (state.tab === "overview") renderOverview();
    else if (state.tab === "inquiries") renderInquiries();
    else if (state.tab === "products") renderProducts();
    else if (state.tab === "settings") renderSettings();
    else if (state.tab === "analytics") renderAnalytics();
  }

  function statCard(num, label) {
    var c = el("div", "card stat");
    c.appendChild(el("div", "num", num));
    c.appendChild(el("div", "label", label));
    return c;
  }

  function renderOverview() {
    var counts = { new: 0, pending: 0, in_progress: 0, completed: 0, cancelled: 0 };
    state.inquiries.forEach(function (q) { if (counts[q.status] !== undefined) counts[q.status]++; });
    var published = state.products.filter(function (p) { return p.published; }).length;

    var grid = el("div", "grid stats");
    grid.appendChild(statCard(counts.new, "New inquiries"));
    grid.appendChild(statCard(counts.pending + counts.in_progress, "In progress / pending"));
    grid.appendChild(statCard(counts.completed, "Completed inquiries"));
    grid.appendChild(statCard(published + " / " + state.products.length, "Products published"));
    app.appendChild(grid);

    var byStatus = card("Inquiries by status");
    var t = el("table");
    var tbody = el("tbody");
    STATUSES.forEach(function (s) {
      var tr = el("tr");
      var td1 = el("td"); var sp = el("span", "status " + s, statusLabel(s)); td1.appendChild(sp);
      tr.appendChild(td1);
      tr.appendChild(el("td", null, counts[s]));
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    byStatus.appendChild(t);
    if (!state.inquiries.length) {
      byStatus.appendChild(el("p", "muted small",
        "No inquiries in the database yet. When a visitor submits the custom-design form, it appears here."));
    }
    app.appendChild(byStatus);

    app.appendChild(websiteCard(function () {
      state.website = null; renderDashboard();
      checkWebsite().then(renderDashboard);
    }));

    var a = card("Analytics connection");
    if (cfg.GA4_MEASUREMENT_ID) {
      a.appendChild(el("p", null, "GA4 is configured (" + cfg.GA4_MEASUREMENT_ID + "). Open the Analytics tab for reports."));
    } else {
      a.appendChild(el("p", null, "Analytics is not connected yet (GA4_MEASUREMENT_ID is empty in config.js). No visitor numbers exist yet."));
    }
    app.appendChild(a);

    var recent = card("Recent inquiries");
    if (!state.inquiries.length) {
      recent.appendChild(el("p", "muted", "Nothing yet."));
    } else {
      recent.appendChild(inquiriesTable(state.inquiries.slice(0, 8)));
    }
    app.appendChild(recent);
  }

  /* ---------- Inquiries ---------- */
  function inquiriesTable(list) {
    var wrap = el("div", "table-wrap");
    var t = el("table");
    var thead = el("thead");
    var htr = el("tr");
    ["Reference", "Name", "Category", "Status", "Quoted", "Received"].forEach(function (h) {
      htr.appendChild(el("th", null, h));
    });
    thead.appendChild(htr);
    t.appendChild(thead);
    var tbody = el("tbody");
    list.forEach(function (q) {
      var tr = el("tr", "rowlink");
      tr.appendChild(el("td", null, q.reference || "—"));
      tr.appendChild(el("td", null, q.name || "—"));
      tr.appendChild(el("td", null, q.category || "—"));
      var tdS = el("td"); tdS.appendChild(el("span", "status " + q.status, statusLabel(q.status))); tr.appendChild(tdS);
      tr.appendChild(el("td", null, money(q.quoted_price_usd)));
      tr.appendChild(el("td", null, fmtDate(q.created_at)));
      tr.addEventListener("click", function () { openInquiry(q); });
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    wrap.appendChild(t);
    return wrap;
  }

  function renderInquiries() {
    var c = card("Custom-design inquiries");
    var toolbar = el("div", "toolbar");
    var filter = selectEl(
      [{ value: "all", label: "All statuses" }].concat(
        STATUSES.map(function (s) { return { value: s, label: statusLabel(s) }; })),
      state.inquiryFilter);
    filter.addEventListener("change", function () {
      state.inquiryFilter = filter.value; renderDashboard();
    });
    toolbar.appendChild(filter);
    var list = state.inquiryFilter === "all"
      ? state.inquiries
      : state.inquiries.filter(function (q) { return q.status === state.inquiryFilter; });
    toolbar.appendChild(el("span", "muted small", list.length + " shown"));
    c.appendChild(toolbar);
    if (!list.length) {
      c.appendChild(el("p", "muted",
        state.inquiries.length ? "No inquiries with this status." :
        "No inquiries yet. New custom-design requests from the website will appear here."));
    } else {
      c.appendChild(inquiriesTable(list));
      c.appendChild(el("p", "muted small", "Tap a row to open it, change status, add private notes, or set a quoted price (USD)."));
    }
    app.appendChild(c);
  }

  function openInquiry(q) {
    var box = el("div");
    box.appendChild(el("h2", null, "Inquiry " + (q.reference || "")));
    var dl = el("dl", "kv");
    function kv(k, v) {
      if (v === null || v === undefined || v === "") return;
      dl.appendChild(el("dt", null, k));
      dl.appendChild(el("dd", null, v));
    }
    kv("Name", q.name);
    kv("Email", q.email);
    kv("Category", q.category);
    kv("Idea", q.idea);
    kv("Colors / style", q.colors_style);
    kv("Intended use", q.intended_use);
    kv("File format", q.file_format);
    kv("Dimensions / model", q.dimensions_model);
    kv("Budget range", q.budget_range);
    kv("Deadline", q.deadline);
    kv("Notes", q.notes);
    kv("Source page", q.source_page);
    kv("UTM", q.utm ? JSON.stringify(q.utm) : "");
    kv("Received", fmtDate(q.created_at));
    kv("Updated", fmtDate(q.updated_at));
    box.appendChild(dl);

    var refBox = el("div");
    if (q.reference_path) {
      refBox.appendChild(el("p", "muted small", "Loading reference image (private, signed link)…"));
      sb.storage.from("inquiry-references").createSignedUrl(q.reference_path, 3600)
        .then(function (res) {
          clear(refBox);
          if (res.error || !res.data) {
            refBox.appendChild(el("p", "muted small",
              "Reference file exists (" + q.reference_path + ") but a signed link could not be created: " +
              (res.error ? res.error.message : "unknown error")));
            return;
          }
          var img = document.createElement("img");
          img.className = "ref";
          img.alt = "Customer reference image";
          img.src = res.data.signedUrl;
          refBox.appendChild(img);
          var link = el("a", null, "Open reference file");
          link.href = res.data.signedUrl;
          link.target = "_blank"; link.rel = "noopener";
          refBox.appendChild(el("p", null)).appendChild(link);
        })
        .catch(function (err) {
          clear(refBox);
          refBox.appendChild(el("p", "muted small", "Reference image error: " + err.message));
        });
    }
    box.appendChild(refBox);

    var statusSel = selectEl(
      STATUSES.map(function (s) { return { value: s, label: statusLabel(s) }; }), q.status);
    box.appendChild(field("Status", statusSel));
    var notes = textarea(q.internal_notes || "");
    box.appendChild(field("Internal notes (private — customer never sees this)", notes));
    var price = input("number", q.quoted_price_usd === null ? "" : q.quoted_price_usd, "e.g. 49.99");
    price.step = "0.01"; price.min = "0";
    box.appendChild(field("Quoted price (USD)", price));

    var msg = el("div");
    box.appendChild(msg);
    var row = el("div", "row");
    row.style.marginTop = "18px";
    var save = btn("Save changes", "gold", function () {
      save.disabled = true;
      var patch = {
        status: statusSel.value,
        internal_notes: notes.value.trim() || null,
        quoted_price_usd: price.value === "" ? null : Number(price.value),
      };
      sb.from("inquiries").update(patch).eq("id", q.id)
        .then(function (res) {
          if (res.error) {
            clear(msg); msg.appendChild(el("div", "error", "Save failed: " + res.error.message));
            save.disabled = false; return;
          }
          closeModal();
          loadAll().then(renderDashboard);
        })
        .catch(function (err) {
          clear(msg); msg.appendChild(el("div", "error", "Save failed: " + err.message));
          save.disabled = false;
        });
    });
    row.appendChild(save);
    if (q.email) {
      var mail = el("a", "btn", "Reply by email");
      mail.href = "mailto:" + encodeURIComponent(q.email) +
        "?subject=" + encodeURIComponent("TonyAfterDark — your custom design " + (q.reference || ""));
      mail.style.textDecoration = "none";
      row.appendChild(mail);
    }
    row.appendChild(btn("Close", "", closeModal));
    box.appendChild(row);
    openModal(box);
  }

  /* ---------- Products ---------- */
  function renderProducts() {
    var c = card("Products");
    c.appendChild(el("p", "muted small",
      "Digital files only, prices in USD. Seeded Gumroad products start unpublished — " +
      "review each one, add an image URL if you want, then Publish. The public site only " +
      "ever sees published products (enforced by database security rules)."));
    var toolbar = el("div", "toolbar");
    toolbar.appendChild(btn("Add product", "gold", function () { openProductForm(null); }));
    toolbar.appendChild(el("span", "muted small",
      state.products.filter(function (p) { return p.published; }).length +
      " published of " + state.products.length));
    c.appendChild(toolbar);

    if (!state.products.length) {
      c.appendChild(el("p", "muted", "No products in the database yet. Add the first one above."));
      app.appendChild(c);
      return;
    }
    var wrap = el("div", "table-wrap");
    var t = el("table");
    var thead = el("thead"); var htr = el("tr");
    ["Title", "Category", "Price", "Published", "Featured", "Actions"].forEach(function (h) {
      htr.appendChild(el("th", null, h));
    });
    thead.appendChild(htr); t.appendChild(thead);
    var tbody = el("tbody");
    state.products.forEach(function (p) {
      var tr = el("tr");
      var tdTitle = el("td");
      tdTitle.appendChild(el("div", null, p.title || "—"));
      tdTitle.appendChild(el("div", "muted small", p.slug || ""));
      if (p.buy_url) {
        var a = el("a", "small", "Buy link");
        a.href = p.buy_url; a.target = "_blank"; a.rel = "noopener";
        tdTitle.appendChild(a);
      }
      tr.appendChild(tdTitle);
      tr.appendChild(el("td", null, p.category || "—"));
      tr.appendChild(el("td", null, money(p.price_usd)));
      var tdPub = el("td");
      tdPub.appendChild(p.published ? pill("Published", "ok") : pill("Draft", "warn"));
      tr.appendChild(tdPub);
      tr.appendChild(el("td", null, p.featured ? "Yes" : "—"));
      var tdAct = el("td");
      var actRow = el("div", "row");
      actRow.appendChild(btn(p.published ? "Unpublish" : "Publish", "", function () {
        sb.from("products").update({ published: !p.published }).eq("id", p.id)
          .then(function (res) {
            if (res.error) window.alert("Update failed: " + res.error.message);
            loadAll().then(renderDashboard);
          });
      }));
      actRow.appendChild(btn("Edit", "", function () { openProductForm(p); }));
      actRow.appendChild(btn("Delete", "danger", function () {
        if (!window.confirm("Delete product “" + (p.title || p.slug) + "”? This cannot be undone.")) return;
        sb.from("products").delete().eq("id", p.id).then(function (res) {
          if (res.error) window.alert("Delete failed: " + res.error.message);
          loadAll().then(renderDashboard);
        });
      }));
      tdAct.appendChild(actRow);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    wrap.appendChild(t);
    c.appendChild(wrap);
    app.appendChild(c);
  }

  function slugify(s) {
    return String(s || "").toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  }

  function openProductForm(p) {
    var isNew = !p;
    p = p || {};
    var box = el("div");
    box.appendChild(el("h2", null, isNew ? "Add product" : "Edit product"));
    var grid = el("div", "form-grid");

    var title = input("text", p.title || "");
    var slug = input("text", p.slug || "", "auto-from-title");
    var category = input("text", p.category || "", "e.g. Wallpapers");
    var type = input("text", p.type || "Digital download");
    var style = input("text", p.style || "");
    var character = input("text", p.character || "");
    var colors = input("text", (p.colors || []).join(", "), "purple, gold, black");
    var price = input("number", p.price_usd === null || p.price_usd === undefined ? "" : p.price_usd, "9.99");
    price.step = "0.01"; price.min = "0";
    var format = input("text", p.format || "", "PDF / PNG (ZIP) / JPG");
    var resolution = input("text", p.resolution || "", "e.g. 1440×2560");
    var license = input("text", p.license || "Personal use");
    var imageUrl = input("url", p.image_url || "", "https://…");
    var buyUrl = input("url", p.buy_url || "", "https://antoinehema.gumroad.com/l/…");
    var sortOrder = input("number", p.sort_order === undefined ? 0 : p.sort_order);
    sortOrder.step = "1";

    grid.appendChild(field("Title *", title));
    grid.appendChild(field("Slug *", slug));
    grid.appendChild(field("Category", category));
    grid.appendChild(field("Type", type));
    grid.appendChild(field("Style", style));
    grid.appendChild(field("Character", character));
    grid.appendChild(field("Colors (comma separated)", colors));
    grid.appendChild(field("Price (USD)", price));
    grid.appendChild(field("Format", format));
    grid.appendChild(field("Resolution", resolution));
    grid.appendChild(field("License", license));
    grid.appendChild(field("Sort order", sortOrder));
    box.appendChild(grid);
    box.appendChild(field("Image URL", imageUrl));
    box.appendChild(field("Buy URL (Gumroad / Ko-fi)", buyUrl));
    var desc = textarea(p.description || "");
    box.appendChild(field("Description", desc));

    function checkBox(labelText, checked) {
      var lab = el("label", "check");
      var cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = Boolean(checked);
      lab.appendChild(cb);
      lab.appendChild(el("span", null, labelText));
      return { lab: lab, cb: cb };
    }
    var customizable = checkBox("Customizable (customer can request changes)", p.customizable);
    var featured = checkBox("Featured", p.featured);
    var published = checkBox("Published (visible on the public site)", p.published);
    box.appendChild(customizable.lab);
    box.appendChild(featured.lab);
    box.appendChild(published.lab);

    var msg = el("div");
    box.appendChild(msg);
    var row = el("div", "row");
    row.style.marginTop = "18px";
    var save = btn(isNew ? "Create product" : "Save product", "gold", function () {
      var finalSlug = slugify(slug.value || title.value);
      if (!title.value.trim() || !finalSlug) {
        clear(msg);
        msg.appendChild(el("div", "error", "Title and slug are required."));
        return;
      }
      save.disabled = true;
      var payload = {
        title: title.value.trim(),
        slug: finalSlug,
        category: category.value.trim() || null,
        type: type.value.trim() || null,
        style: style.value.trim() || null,
        character: character.value.trim() || null,
        colors: colors.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean),
        price_usd: price.value === "" ? null : Number(price.value),
        format: format.value.trim() || null,
        resolution: resolution.value.trim() || null,
        license: license.value.trim() || "Personal use",
        image_url: imageUrl.value.trim() || null,
        buy_url: buyUrl.value.trim() || null,
        description: desc.value.trim() || null,
        sort_order: Number(sortOrder.value || 0),
        customizable: customizable.cb.checked,
        featured: featured.cb.checked,
        published: published.cb.checked,
      };
      var q = isNew
        ? sb.from("products").insert(payload)
        : sb.from("products").update(payload).eq("id", p.id);
      q.then(function (res) {
        if (res.error) {
          clear(msg);
          msg.appendChild(el("div", "error", "Save failed: " + res.error.message));
          save.disabled = false; return;
        }
        closeModal();
        loadAll().then(renderDashboard);
      }).catch(function (err) {
        clear(msg);
        msg.appendChild(el("div", "error", "Save failed: " + err.message));
        save.disabled = false;
      });
    });
    row.appendChild(save);
    row.appendChild(btn("Cancel", "", closeModal));
    box.appendChild(row);
    openModal(box);
  }

  /* ---------- Settings ---------- */
  function renderSettings() {
    var ann = state.settings.announcement || {};
    var contact = state.settings.contact || {};
    var socials = state.settings.socials || {};

    var c = card("Site settings");
    c.appendChild(el("p", "muted small",
      "These values are stored in the site_settings table and are publicly readable, " +
      "so only put public information here. The storefront reads them when it loads."));

    c.appendChild(el("h3", null, "Announcement bar"));
    var annText = input("text", ann.text || "", "e.g. New drop every day — digital files, instant download");
    c.appendChild(field("Announcement text", annText));
    var annLab = el("label", "check");
    var annEnabled = document.createElement("input");
    annEnabled.type = "checkbox"; annEnabled.checked = Boolean(ann.enabled);
    annLab.appendChild(annEnabled);
    annLab.appendChild(el("span", null, "Show announcement"));
    c.appendChild(annLab);

    c.appendChild(el("h3", null, "Contact"));
    var grid1 = el("div", "form-grid");
    var contactEmail = input("email", contact.email || "", "TonyAfterDark email (not Hello World)");
    var contactWhats = input("text", contact.whatsapp || "", "International format, digits only");
    grid1.appendChild(field("Contact email", contactEmail));
    grid1.appendChild(field("WhatsApp number", contactWhats));
    c.appendChild(grid1);

    c.appendChild(el("h3", null, "Social links"));
    var socialKeys = ["facebook", "gumroad", "kofi", "pinterest", "instagram", "youtube", "tiktok"];
    var socialInputs = {};
    var grid2 = el("div", "form-grid");
    socialKeys.forEach(function (k) {
      socialInputs[k] = input("url", socials[k] || "", "https://…");
      grid2.appendChild(field(k, socialInputs[k]));
    });
    c.appendChild(grid2);

    var msg = el("div");
    c.appendChild(msg);
    var row = el("div", "row");
    row.style.marginTop = "18px";
    var save = btn("Save settings", "gold", function () {
      save.disabled = true;
      var socialValue = {};
      socialKeys.forEach(function (k) { socialValue[k] = socialInputs[k].value.trim(); });
      var rows = [
        { key: "announcement", value: { text: annText.value.trim(), enabled: annEnabled.checked } },
        { key: "contact", value: { email: contactEmail.value.trim(), whatsapp: contactWhats.value.trim() } },
        { key: "socials", value: socialValue },
      ];
      sb.from("site_settings").upsert(rows, { onConflict: "key" }).then(function (res) {
        save.disabled = false;
        clear(msg);
        if (res.error) msg.appendChild(el("div", "error", "Save failed: " + res.error.message));
        else {
          msg.appendChild(el("div", "success", "Settings saved."));
          loadAll().then(renderDashboard);
        }
      }).catch(function (err) {
        save.disabled = false;
        clear(msg);
        msg.appendChild(el("div", "error", "Save failed: " + err.message));
      });
    });
    row.appendChild(save);
    c.appendChild(row);
    app.appendChild(c);
  }

  /* ---------- Analytics ---------- */
  function renderAnalytics() {
    var c = card("Analytics (Google Analytics 4)");
    if (!cfg.GA4_MEASUREMENT_ID) {
      c.appendChild(el("p", null,
        "Analytics is not connected: GA4_MEASUREMENT_ID is empty in config.js. " +
        "There are no visitor numbers to show yet — this page will never invent them."));
      var steps = el("ol", "steps");
      [
        "Go to analytics.google.com and create a GA4 property for TonyAfterDark.",
        "Add a Web data stream for https://tony0m.github.io/TonyAfterDark-/",
        "Copy the Measurement ID (it looks like G-XXXXXXXXXX).",
        "Paste it into config.js as GA4_MEASUREMENT_ID and publish the site.",
        "Visitors are then counted only after they accept the cookie banner.",
        "To see numbers inside this dashboard too, deploy the ga-report Edge Function (setup guide, Part 5).",
      ].forEach(function (s) { steps.appendChild(el("li", null, s)); });
      c.appendChild(steps);
      app.appendChild(c);
      return;
    }

    c.appendChild(el("p", null, "GA4 measurement ID: " + cfg.GA4_MEASUREMENT_ID));
    var row = el("div", "row");
    var gaLink = el("a", "btn", "Open Google Analytics (realtime)");
    gaLink.href = "https://analytics.google.com/";
    gaLink.target = "_blank"; gaLink.rel = "noopener";
    gaLink.style.textDecoration = "none";
    row.appendChild(gaLink);
    var loadBtn = btn(state.analyticsLoading ? "Loading…" : "Load report here", "gold", loadAnalytics);
    loadBtn.disabled = state.analyticsLoading;
    row.appendChild(loadBtn);
    c.appendChild(row);
    c.appendChild(el("p", "muted small",
      "“Load report here” calls the ga-report Supabase Edge Function, which asks Google " +
      "for real numbers. If the function is not deployed yet, you will see Google's / " +
      "Supabase's real error below — not sample data."));
    app.appendChild(c);

    if (state.analyticsLoading) {
      var lc = card("Report");
      lc.appendChild(el("p", "muted", "Asking Google Analytics…"));
      app.appendChild(lc);
      return;
    }
    if (!state.analytics) return;
    if (state.analytics.error) {
      var ec = card("Report could not load");
      ec.appendChild(el("div", "error", state.analytics.error));
      ec.appendChild(el("p", "muted small",
        "Most common cause: the ga-report Edge Function is not deployed, or its GA secrets " +
        "are not set. Follow Part 5 of supabase/README-SETUP.md, then try again."));
      app.appendChild(ec);
      return;
    }
    renderAnalyticsReport(state.analytics);
  }

  function loadAnalytics() {
    state.analyticsLoading = true;
    state.analytics = null;
    renderDashboard();
    sb.functions.invoke("ga-report", { body: {} })
      .then(function (res) {
        state.analyticsLoading = false;
        if (res.error) {
          var detail = res.error.message || "Edge Function error";
          // supabase-js hides the response body; try to read it for a real reason.
          if (res.error.context && typeof res.error.context.json === "function") {
            return res.error.context.json().then(function (body) {
              state.analytics = { error: detail + (body && body.error ? " — " + body.error : "") };
              renderDashboard();
            }).catch(function () {
              state.analytics = { error: detail };
              renderDashboard();
            });
          }
          state.analytics = { error: detail };
        } else if (res.data && res.data.error) {
          state.analytics = { error: res.data.error };
        } else {
          state.analytics = res.data || { error: "Empty response from ga-report." };
        }
        renderDashboard();
      })
      .catch(function (err) {
        state.analyticsLoading = false;
        state.analytics = { error: err.message };
        renderDashboard();
      });
  }

  function reportTable(title, headers, rows) {
    var c = card(title);
    if (!rows || !rows.length) {
      c.appendChild(el("p", "muted", "No data returned for this section yet."));
      return c;
    }
    var wrap = el("div", "table-wrap");
    var t = el("table");
    var thead = el("thead"); var htr = el("tr");
    headers.forEach(function (h) { htr.appendChild(el("th", null, h)); });
    thead.appendChild(htr); t.appendChild(thead);
    var tbody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      r.forEach(function (cell) { tr.appendChild(el("td", null, cell)); });
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    wrap.appendChild(t);
    c.appendChild(wrap);
    return c;
  }

  function renderAnalyticsReport(d) {
    var totals = d.totals || {};
    var grid = el("div", "grid stats");
    function periodCard(label, p) {
      p = p || {};
      var c = el("div", "card stat");
      c.appendChild(el("div", "num", p.activeUsers !== undefined ? p.activeUsers : "—"));
      c.appendChild(el("div", "label", label + " · active users"));
      c.appendChild(el("p", "muted small",
        "Sessions: " + (p.sessions !== undefined ? p.sessions : "—") +
        " · Page views: " + (p.screenPageViews !== undefined ? p.screenPageViews : "—")));
      return c;
    }
    grid.appendChild(periodCard("Today", totals.today));
    grid.appendChild(periodCard("Last 7 days", totals.last7Days));
    grid.appendChild(periodCard("Last 30 days", totals.last30Days));
    if (d.realtime) {
      var rc = el("div", "card stat");
      rc.appendChild(el("div", "num", d.realtime.activeUsers !== undefined ? d.realtime.activeUsers : "—"));
      rc.appendChild(el("div", "label", "Realtime · active now"));
      grid.appendChild(rc);
    }
    app.appendChild(grid);
    if (d.generatedAt) {
      var note = card(null);
      note.appendChild(el("p", "muted small", "Report generated " + fmtDate(d.generatedAt) + " from Google Analytics 4."));
      app.appendChild(note);
    }
    app.appendChild(reportTable("Visitors by country (last 30 days)",
      ["Country", "Active users", "Sessions"],
      (d.byCountry || []).map(function (r) { return [r.country, r.activeUsers, r.sessions]; })));
    app.appendChild(reportTable("Traffic sources (last 30 days)",
      ["Source / medium", "Active users", "Sessions"],
      (d.bySourceMedium || []).map(function (r) { return [r.sessionSourceMedium, r.activeUsers, r.sessions]; })));
    app.appendChild(reportTable("Top pages (last 30 days)",
      ["Page", "Views", "Active users"],
      (d.topPages || []).map(function (r) { return [r.pagePath, r.screenPageViews, r.activeUsers]; })));
    if (d.realtime && d.realtime.byCountry) {
      app.appendChild(reportTable("Realtime by country",
        ["Country", "Active users"],
        d.realtime.byCountry.map(function (r) { return [r.country, r.activeUsers]; })));
    }
  }

  /* ---------- Boot ---------- */
  function boot() {
    if (!configured) {
      renderSetup();
      checkWebsite().then(renderSetup);
      return;
    }
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      setConn("Supabase library failed to load", "bad");
      clear(app);
      var c = card("Could not load the Supabase library");
      c.appendChild(el("p", null,
        "config.js has Supabase values, but the supabase-js CDN script did not load. " +
        "Check your internet connection and reload. No data is shown until it loads."));
      app.appendChild(c);
      return;
    }
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    sb.auth.getSession().then(function (res) {
      var session = res.data && res.data.session;
      if (session && session.user) verifyAdmin(session.user);
      else {
        renderLogin("");
        checkWebsite().then(function () { if (!state.user) renderLogin(""); });
      }
    }).catch(function (err) { renderLogin("Could not check your session: " + err.message); });

    sb.auth.onAuthStateChange(function (event) {
      if (event === "SIGNED_OUT" && state.user) {
        state.user = null;
        renderLogin("");
      }
    });
  }

  boot();
})();
