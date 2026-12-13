const RADIO_URL = "https://rtradio.netlify.app/";
const DISCORD_URL = "https://discord.gg/Tc7YdK4Wae";
const HAULMP_URL = "https://vtc.haulmp.com/LumoraLogistics";
const HERO_IMAGE = "https://images.unsplash.com/photo-1519003722824-194d4455a60c?auto=format&fit=crop&w=1400&q=85";
const DISCORD_ICON = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 8.5c2.8-1.6 6.2-1.6 9 0 1.1 1.6 1.8 3.3 2.1 5.2-1.2 1.3-2.7 2.2-4.3 2.6l-.8-1.2m-5.3 0-.8 1.2c-1.6-.4-3.1-1.3-4.3-2.6.3-1.9 1-3.6 2.1-5.2Z"/><path d="M9 12h.01M15 12h.01"/></svg>';
const HAULMP_ICON = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11.5v10H3zM14.5 10h4l2.5 2.8V17h-6.5z"/><circle cx="7" cy="18" r="1.8"/><circle cx="18" cy="18" r="1.8"/></svg>';
const state = { page: "home", dashboardTab: "overview", sidebarCollapsed: false, publicData: null, me: null, adminData: null, category: "All", reviewSort: "newest", revealObserver: null };
const main = document.querySelector("#main-content");
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const dateText = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date to be announced" : date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const toast = (message, type = "success") => {
  const item = document.createElement("div");
  item.className = `toast ${type}`;
  item.textContent = message;
  $(".toast-region").append(item);
  setTimeout(() => item.remove(), 4200);
};
async function api(url, options = {}) {
  const headers = { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...options.headers };
  if (state.me?.csrfToken) headers["X-CSRF-Token"] = state.me.csrfToken;
  const response = await fetch(url, { credentials: "same-origin", ...options, headers });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    if (data.code && ["session_expired", "unauthorized", "not_member", "unauthorized_role", "bot_unavailable", "permissions_unavailable"].includes(data.code)) {
      location.assign(`/?page=dashboard&authError=${encodeURIComponent(data.code)}`);
    }
    throw new Error(data.error || data.message || `Request failed (${response.status}).`);
  }
  return data;
}
const icon = (symbol, cls = "") => `<span class="${cls}" aria-hidden="true">${symbol}</span>`;
const empty = (message, symbol = "✦") => `<div class="empty-state">${icon(symbol, "empty-icon")}<div>${escapeHtml(message)}</div></div>`;
const pageTop = (tag, title, intro) => `<section class="page-top"><div class="container"><span class="eyebrow">${escapeHtml(tag)}</span><h1 class="page-heading">${title}</h1><p class="section-intro">${escapeHtml(intro)}</p></div></section>`;
const imageUrl = (url, fallback = "") => escapeHtml(url || fallback);

async function init() {
  $("#year").textContent = new Date().getFullYear();
  try {
    [state.publicData, state.me] = await Promise.all([api("/api/public"), api("/api/me")]);
    applyLinks();
    render();
  } catch (error) {
    main.innerHTML = `<section class="section container">${empty(`We couldn't load the site content. ${error.message}`, "!")}</section>`;
  }
}
function applyLinks() {
  const settings = state.publicData?.settings || {};
  $$("[data-discord]").forEach(link => {
    link.href = DISCORD_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  });
  $$("[data-haulmp]").forEach(link => {
    link.href = HAULMP_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  });
  $$("[data-truckersmp]").forEach(link => link.href = settings.truckersmp_url || "#");
  $$("[data-radio]").forEach(link => {
    link.href = RADIO_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  });
  $$("[data-partnership]").forEach(link => link.href = settings.partnership_url || settings.discord_url || "#");
}
function render() {
  state.page = new URLSearchParams(location.search).get("page") || "home";
  if (!["home", "about", "gallery", "events", "partners", "reviews", "dashboard"].includes(state.page)) state.page = "home";
  $$(".main-nav [data-page]").forEach(link => link.classList.toggle("active", link.dataset.page === state.page));
  if (state.page === "home") main.innerHTML = homePage();
  if (state.page === "about") main.innerHTML = aboutPage();
  if (state.page === "gallery") main.innerHTML = galleryPage();
  if (state.page === "events") main.innerHTML = eventsPage();
  if (state.page === "partners") main.innerHTML = partnersPage();
  if (state.page === "reviews") main.innerHTML = reviewsPage();
  if (state.page === "dashboard") renderDashboard();
  animateStats();
  animatePage();
  bindPageEvents();
}
function animatePage() {
  main.classList.remove("page-enter");
  void main.offsetWidth;
  main.classList.add("page-enter");
  state.revealObserver?.disconnect();
  if (!("IntersectionObserver" in window)) return;
  state.revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      state.revealObserver.unobserve(entry.target);
    });
  }, { threshold: 0.1 });
  $$(".page-top, .split-heading, .glass-card, .cta-band", main).forEach(item => {
    item.classList.add("reveal-in");
    state.revealObserver.observe(item);
  });
}
function animateStats() {
  $$("[data-count]").forEach(node => {
    const match = node.dataset.count.match(/^(\d+(?:\.\d+)?)(.*)$/);
    if (!match || Number(match[1]) === 0) return;
    const target = Number(match[1]);
    const suffix = match[2];
    const hasPlus = Boolean(node.querySelector(".plus"));
    const started = performance.now();
    const duration = 850;
    const tick = now => {
      const progress = Math.min((now - started) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = target * eased;
      node.innerHTML = `${Number.isInteger(target) ? Math.round(value) : value.toFixed(1)}${escapeHtml(suffix)}${hasPlus ? '<span class="plus">+</span>' : ""}`;
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
function homePage() {
  const { settings = {}, gallery = [], events = [], partners = [] } = state.publicData;
  const featured = gallery.filter(item => item.featured).slice(0, 3);
  const heroPhoto = featured[0] || gallery[0] || { image: HERO_IMAGE, title: "A Lumora journey", category: "On the road" };
  const soon = events.filter(event => new Date(event.date) >= new Date()).slice(0, 2);
  const stats = [
    [settings.total_drivers || "0", "Drivers", "+"],
    [settings.total_convoys || "0", "Convoys hosted", "+"],
    [settings.total_distance || "0", "Total miles driven", "+"],
    [partners.length, "VTC partners", ""],
  ];
  return `
    <section class="hero"><div class="hero-grid">
      <div class="hero-copy glass-card">
        <a class="brand hero-brand" href="/" data-page="home"><span class="brand-mark"><svg viewBox="0 0 42 42" aria-hidden="true"><path d="M7 29.5 18.7 8l5.1 9.2 4.1-7.5L37 29.5H7Z"/><path d="M13.2 29.5 21 15l8.4 14.5M12 34h18"/></svg></span><span class="brand-name">LUMORA<span>LOGISTICS</span></span></a>
        <div class="hero-kicker"><span class="status-pulse"></span> VIRTUAL TRUCKING COMPANY</div>
        <h1>Moving<br><span class="accent">Forward,</span><br>Together.</h1>
        <p class="hero-description">${escapeHtml(settings.hero_intro)}</p>
        <div class="hero-actions"><a class="button button-primary" href="${DISCORD_URL}" data-discord target="_blank" rel="noopener noreferrer">${DISCORD_ICON} JOIN OUR DISCORD <span>↗</span></a><a class="button button-glass" href="${HAULMP_URL}" data-haulmp target="_blank" rel="noopener noreferrer">${HAULMP_ICON} VIEW OUR VTC <span>↗</span></a></div>
        <div class="hero-meta"><span class="hero-meta-line"></span><span>Good people. Great roads. Your next chapter starts here.</span></div>
      </div>
      <button class="hero-visual glass-card gallery-item" type="button" data-lightbox="${imageUrl(heroPhoto.image)}" data-caption="${escapeHtml(heroPhoto.description || heroPhoto.title || heroPhoto.category || "A Lumora journey")}">
        <img src="${imageUrl(heroPhoto.image)}" alt="${escapeHtml(heroPhoto.title || heroPhoto.description || "A Lumora journey on the road")}" fetchpriority="high">
        <span class="feature-shade"></span><span class="feature-topline"><span class="feature-indicator"></span> FEATURED JOURNEY</span>
        <span class="feature-caption"><small>${escapeHtml(heroPhoto.category || "LUMORA LOGISTICS")}</small><strong>${escapeHtml(heroPhoto.title || heroPhoto.description || "Together, the road is ours.")}</strong></span>
        <span class="feature-open" aria-hidden="true">↗</span>
      </button>
    </div></section>
    <div class="stats-wrap"><div class="stats-panel">${stats.map(([value, label, plus]) => `<div class="stat"><div class="stat-number" data-count="${escapeHtml(value)}">${escapeHtml(value)}${plus ? '<span class="plus">+</span>' : ""}</div><div class="stat-label">${escapeHtml(label)}</div></div>`).join("")}</div></div>
    <section class="section"><div class="container">
      <div class="split-heading"><div><span class="eyebrow">A little about us</span><h2>More than miles.<br>It's the people.</h2></div><a class="text-link" href="/?page=about" data-page="about">Get to know Lumora <span>↗</span></a></div>
      <div class="story-grid"><article class="glass-card story-card featured-story"><span class="story-index">01 / OUR STORY</span><h3>It started with a shared road.</h3><p>${escapeHtml(settings.story)}</p></article><article class="glass-card story-card"><span class="story-index">02 / OUR MISSION</span><h3>Make every mile matter.</h3><p>${escapeHtml(settings.mission)}</p></article></div>
      <div class="values-grid"><article class="glass-card value-card"><div class="value-icon">↗</div><h3>Our difference</h3><p>${escapeHtml(settings.difference)}</p></article><article class="glass-card value-card"><div class="value-icon">◎</div><h3>Our community</h3><p>${escapeHtml(settings.community)}</p></article><article class="glass-card value-card"><div class="value-icon">✳</div><h3>Our promise</h3><p>Good company, considerate driving, and a place where you can always feel at home.</p></article></div>
    </div></section>
    <section class="section haulmp-section"><div class="container"><div class="haulmp-card glass-card"><div class="haulmp-mark" aria-hidden="true"><span>H</span><small>HAULMP</small></div><div class="haulmp-copy"><span class="eyebrow">Official VTC listing</span><h2>Find Lumora on HaulMP.</h2><p>We’re officially listed on HaulMP. Visit our VTC page to learn more about Lumora Logistics and follow our journey.</p></div><a class="button button-glass haulmp-action" href="${HAULMP_URL}" data-haulmp target="_blank" rel="noopener noreferrer">VIEW US ON HAULMP <span>↗</span></a><span class="haulmp-badge">OFFICIAL HAULMP VTC</span></div></div></section>
    <section class="section" style="padding-top:10px"><div class="container"><div class="split-heading"><div><span class="eyebrow">Scenes from the road</span><h2>Good miles, remembered.</h2></div><a class="text-link" href="/?page=gallery" data-page="gallery">Visit the gallery <span>↗</span></a></div>${featured.length ? `<div class="gallery-grid">${featured.map(galleryCard).join("")}</div>` : empty("Our gallery is getting ready for its first convoy photos.")}</div></section>
    <section class="section" style="padding-top:8px"><div class="container"><div class="split-heading"><div><span class="eyebrow">On the horizon</span><h2>Let's meet on the road.</h2></div><a class="text-link" href="/?page=events" data-page="events">All events <span>↗</span></a></div>${soon.length ? `<div class="event-grid">${soon.map(eventCard).join("")}</div>` : empty("No upcoming events just yet. Check back soon, or join Discord to hear when the next convoy is announced.")}</div></section>
    <section class="section recruitment-cta"><div class="container"><div class="cta-band"><div><span class="eyebrow">Your next journey starts here</span><h2>BE PART OF SOMETHING BIGGER.</h2><p>Looking for a welcoming Virtual Trucking Company? Join Lumora Logistics, connect with our community and become part of the journey.</p></div><div class="cta-actions"><a class="button button-primary" href="${DISCORD_URL}" data-discord target="_blank" rel="noopener noreferrer">${DISCORD_ICON} JOIN OUR DISCORD</a><a class="button button-glass" href="${HAULMP_URL}" data-haulmp target="_blank" rel="noopener noreferrer">${HAULMP_ICON} VIEW US ON HAULMP</a><a class="button button-glass radio-cta" href="${RADIO_URL}" data-radio target="_blank" rel="noopener noreferrer"><svg class="radio-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h11v8h-11zM5 3l7-2M5 8h.1M8 8h.1M11 8h.1M5 10.5h6"/></svg> LISTEN LIVE</a></div></div></div></section>`;
}
function aboutPage() {
  const { settings = {} } = state.publicData;
  return `${pageTop("The people behind the miles", "A VTC with room for you.", "Lumora Logistics is a welcoming Virtual Trucking Company built around good company, teamwork and enjoyable drives.")}<section class="section about-page-section"><div class="container"><div class="about-lead glass-card"><div class="about-mark"><span class="brand-mark"><svg viewBox="0 0 42 42" aria-hidden="true"><path d="M7 29.5 18.7 8l5.1 9.2 4.1-7.5L37 29.5H7Z"/><path d="M13.2 29.5 21 15l8.4 14.5M12 34h18"/></svg></span><span>EST. IN COMMUNITY</span></div><div><span class="eyebrow">Our story</span><h2>Better roads begin<br>with better company.</h2><p>${escapeHtml(settings.story)}</p></div><div class="about-visual"><img src="${HERO_IMAGE}" alt="A truck on an open road" loading="lazy"><span>Every journey, shared.</span></div></div><div class="about-grid"><article class="glass-card story-card"><span class="story-index">01 / OUR MISSION</span><div class="value-icon">↗</div><h3>Move forward, together.</h3><p>${escapeHtml(settings.mission)}</p></article><article class="glass-card story-card"><span class="story-index">02 / OUR COMMUNITY</span><div class="value-icon">◎</div><h3>There's a place for you.</h3><p>${escapeHtml(settings.community)}</p></article><article class="glass-card story-card"><span class="story-index">03 / WHY LUMORA?</span><div class="value-icon">✳</div><h3>Come as you are.</h3><p>${escapeHtml(settings.difference)}</p></article></div><div class="cta-band about-cta"><div><h2>Ready to find your people?</h2><p>Join the community, meet the crew and make yourself at home.</p></div><a class="button button-primary" href="${DISCORD_URL}" data-discord target="_blank" rel="noopener noreferrer">Join our Discord ↗</a></div></div></section>`;
}
function galleryCard(item) {
  const title = item.title || item.description || "A Lumora moment";
  return `<button class="gallery-item" type="button" data-lightbox="${escapeHtml(item.image)}" data-caption="${escapeHtml(item.description || title || item.category)}"><img src="${imageUrl(item.image)}" alt="${escapeHtml(title)}" loading="lazy"><span class="gallery-caption"><span>${escapeHtml(title)}<small>${escapeHtml(item.category)}</small></span><span class="gallery-category">VIEW ↗</span></span></button>`;
}
function galleryPage() {
  const list = state.publicData.gallery;
  const categories = ["All", ...new Set(["Convoys", "Trucks", "Events", "Community", ...list.map(item => item.category).filter(Boolean)])];
  const shown = state.category === "All" ? list : list.filter(item => item.category === state.category);
  return `${pageTop("Out on the road", "Our Gallery", "The places we explore, the people we meet, and the little moments that make a great convoy.")}<section class="section" style="padding-top:20px"><div class="container"><div class="category-tabs">${categories.map(category => `<button class="category-tab ${state.category === category ? "active" : ""}" type="button" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("")}</div>${shown.length ? `<div class="gallery-grid">${shown.map(galleryCard).join("")}</div>` : empty("No photos in this collection yet. Join a convoy and help us fill the album!")}</div></section>`;
}
function eventCard(event) {
  return `<article class="glass-card event-card"><div class="event-banner">${event.banner ? `<img src="${imageUrl(event.banner)}" alt="" loading="lazy">` : ""}<span class="event-date-badge">${escapeHtml(dateText(event.date))}</span></div><div class="event-body"><h3>${escapeHtml(event.name)}</h3><div class="event-route">${escapeHtml(event.departure)} <span>→</span> ${escapeHtml(event.destination)}</div><div class="event-facts"><span>◉ ${escapeHtml(event.server)}</span><span>↗ ${escapeHtml(event.distance)}</span></div><p>${escapeHtml(event.description)}</p><div class="card-actions">${event.truckersmp_url ? `<a class="button button-glass" href="${imageUrl(event.truckersmp_url)}" target="_blank" rel="noopener">Event details ↗</a>` : ""}${event.rsvp_url ? `<a class="text-link" href="${imageUrl(event.rsvp_url)}" target="_blank" rel="noopener">Discord RSVP ↗</a>` : ""}</div></div></article>`;
}
function eventsPage() {
  const now = new Date();
  const upcoming = state.publicData.events.filter(item => new Date(item.date) >= now).sort((a, b) => new Date(a.date) - new Date(b.date));
  const past = state.publicData.events.filter(item => new Date(item.date) < now).sort((a, b) => new Date(b.date) - new Date(a.date));
  return `${pageTop("Meet us on the road", "Convoys & Events", "From scenic Sunday drives to community-wide gatherings, there's always another road to discover.")}<section class="section" style="padding-top:20px"><div class="container"><div class="split-heading"><div><span class="eyebrow">Coming up</span><h2>Upcoming events</h2></div></div>${upcoming.length ? `<div class="event-grid">${upcoming.map(eventCard).join("")}</div>` : empty("No upcoming events are scheduled right now. Join our Discord and we'll let you know when the next one is posted.")}</div></section><section class="section" style="padding-top:5px"><div class="container"><div class="split-heading"><div><span class="eyebrow">The miles we've shared</span><h2>Past events</h2></div></div>${past.length ? `<div class="event-grid">${past.map(eventCard).join("")}</div>` : empty("Our past event stories will appear here.")}</div></section>`;
}
function partnersPage() {
  const { partners, settings } = state.publicData;
  return `${pageTop("Good company goes further", "Our Partners", "We are proud to share the road with communities who make the TruckersMP world a little more welcoming.")}<section class="section" style="padding-top:20px"><div class="container"><div class="programme glass-card"><div><h2>Better together.</h2><p>Our partnership programme brings like-minded VTCs together through shared convoys, friendly collaboration, and a community-first approach. Interested in joining us?</p></div><a class="button button-primary" href="${DISCORD_URL}" data-discord target="_blank" rel="noopener noreferrer">Become a partner ↗</a></div>${partners.length ? `<div class="partner-grid">${partners.map(partner => `<article class="glass-card partner-card"><div class="partner-logo">${partner.logo ? `<img src="${imageUrl(partner.logo)}" alt="${escapeHtml(partner.name)} logo" loading="lazy">` : escapeHtml(partner.name.slice(0, 1).toUpperCase())}</div><h3>${escapeHtml(partner.name)}</h3><p>${escapeHtml(partner.description)}</p><div class="partner-links">${partner.discord_url ? `<a href="${imageUrl(partner.discord_url)}" target="_blank" rel="noopener">Discord ↗</a>` : ""}${partner.website_url ? `<a href="${imageUrl(partner.website_url)}" target="_blank" rel="noopener">Website ↗</a>` : ""}</div></article>`).join("")}</div>` : empty("Our partner community is growing. Interested? We'd love to hear from you.")}</div></section>`;
}
function reviewCard(review) {
  const initials = escapeHtml(review.username.trim().slice(0, 1).toUpperCase());
  return `<article class="glass-card review-card"><div class="review-top"><div class="review-avatar">${review.avatar ? `<img src="${imageUrl(review.avatar)}" alt="">` : initials}</div><div><div class="review-name">${escapeHtml(review.username)}</div><div class="review-date">${escapeHtml(dateText(review.created_at))}</div></div></div><div class="stars" aria-label="${review.rating} out of 5 stars">${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}</div><p style="margin-top:11px">${escapeHtml(review.review)}</p></article>`;
}
function reviewsPage() {
  const data = state.publicData;
  const reviews = [...data.reviews].sort((a, b) => state.reviewSort === "highest" ? b.rating - a.rating : new Date(b.created_at) - new Date(a.created_at));
  return `${pageTop("A word from the community", "Road stories, told by you.", "Every driver brings something special to our community. Here's what some of our people have to say.")}<section class="section" style="padding-top:18px"><div class="container"><div class="rating-summary glass-card"><div class="rating-score">${data.reviewStats.count ? data.reviewStats.average.toFixed(1) : "—"}</div><div><div class="stars">${data.reviewStats.count ? "★".repeat(Math.round(data.reviewStats.average)) : "☆☆☆☆☆"}</div><p>${data.reviewStats.count} ${data.reviewStats.count === 1 ? "review" : "reviews"} from our community</p></div><label style="margin-left:auto;color:#9eb0c0;font-size:10px">Sort &nbsp;<select id="review-sort" style="padding:8px;border:1px solid var(--line);border-radius:8px;background:#102234;color:#dceaf5;font-size:10px"><option value="newest" ${state.reviewSort === "newest" ? "selected" : ""}>Newest</option><option value="highest" ${state.reviewSort === "highest" ? "selected" : ""}>Highest rated</option></select></label></div>${reviews.length ? `<div class="review-grid">${reviews.map(reviewCard).join("")}</div>` : empty("Be the first to share what makes Lumora special.")}<form class="review-form glass-card" id="review-form"><h3>Leave us a little love</h3><p>Your review will be visible after a quick staff approval.</p><div class="form-grid"><div class="field"><label for="review-username">Discord username</label><input id="review-username" name="username" maxlength="40" required placeholder="e.g. roadfriend"></div><div class="field"><label for="review-avatar">Profile photo URL <span style="color:#8498a9">(optional)</span></label><input id="review-avatar" name="avatar" type="url" placeholder="https://..."></div></div><div class="field"><label>Your rating</label><div class="stars-input">${[5,4,3,2,1].map(n => `<input id="star-${n}" type="radio" name="rating" value="${n}" ${n === 5 ? "checked" : ""}><label for="star-${n}" title="${n} stars">★</label>`).join("")}</div></div><div class="field"><label for="review-text">Your review</label><textarea id="review-text" name="review" minlength="10" maxlength="1200" required placeholder="What has your time with Lumora been like?"></textarea></div><button class="button button-primary" type="submit">Submit for approval <span>↗</span></button></form></div></section>`;
}

const dashboardTabs = [["overview", "◫", "Overview"], ["gallery", "▧", "Gallery"], ["events", "◷", "Events"], ["partners", "◎", "Partners"], ["reviews", "☆", "Reviews"], ["settings", "⚙", "Website settings"], ["staff", "♙", "Staff"]];
async function renderDashboard() {
  if (!state.me?.authenticated) {
    const errors = {
      not_member: ["Server membership required", "Your Discord account is not currently a member of the Lumora Logistics server."],
      unauthorized_role: ["Dashboard access not granted", "Your verified Discord account did not match a configured dashboard role. Check the account shown below and the role IDs configured by the site administrator."],
      auth_failed: ["Discord sign-in failed", "Discord sign-in could not be completed. Please try again."],
      auth_denied: ["Sign-in cancelled", "Discord sign-in was cancelled. Choose Login with Discord to try again."],
      auth_state_failed: ["Secure sign-in check failed", "The secure sign-in check did not match. Start again from this site and keep the same site address open throughout sign-in."],
      oauth_token_failed: ["Discord could not complete sign-in", "Discord rejected the sign-in exchange. The site administrator should verify the OAuth client secret and exact callback URL in the Discord Developer Portal."],
      oauth_profile_failed: ["Discord profile unavailable", "Discord did not return the account profile needed to continue. Please try again shortly."],
      auth_setup: ["Login setup is incomplete", "Discord login is not fully configured yet. Ask the site administrator to finish the secure server-side setup."],
      bot_unavailable: ["Verification temporarily unavailable", "The Lumora verification bot is temporarily unavailable. Please try again shortly."],
      session_expired: ["Your session has expired", "For your security, dashboard sessions expire after eight hours. Sign in again to continue."],
      permissions_unavailable: ["Permissions could not be checked", "We could not verify your Discord permissions. Please try again shortly."],
      unauthorized: ["Staff access", "Sign in with an authorised Discord account to access the dashboard."],
    };
    const errorCode = new URLSearchParams(location.search).get("authError") || state.me?.error || "unauthorized";
    const [title, description] = errors[errorCode] || errors.unauthorized;
    const attemptedAccount = errorCode === "unauthorized_role" && typeof state.me?.attemptedUsername === "string"
      ? `<p>Discord account used: <strong>${escapeHtml(state.me.attemptedUsername)}</strong></p>`
      : "";
    main.innerHTML = `${pageTop("Staff access", "Welcome, team.", "The Lumora staff dashboard is reserved for authorised Discord server members.")}<section class="section" style="padding-top:0"><div class="container"><div class="glass-card story-card auth-card" role="status"><span class="eyebrow">${errorCode === "unauthorized" ? "Secure sign in" : "Access check"}</span><h3 style="margin-top:15px">${escapeHtml(title)}</h3><p style="margin-bottom:20px">${escapeHtml(description)}</p>${attemptedAccount}<a class="button button-primary" href="/auth/discord">${DISCORD_ICON} Login with Discord <span>↗</span></a></div></div></section>`;
    return;
  }
  const username = state.me.user.username;
  main.innerHTML = `${pageTop("Staff workspace", `Welcome, ${escapeHtml(username)}.`, "Here’s what’s happening across Lumora Logistics.")}<section class="section" style="padding-top:0"><div class="container"><div class="dashboard-workspace" data-dashboard-workspace><div class="dashboard-title"><div class="dashboard-profile"><img class="dashboard-avatar" src="${imageUrl(state.me.user.avatar)}" alt="${escapeHtml(username)}'s Discord avatar"><div class="dashboard-identity"><strong>${escapeHtml(username)}</strong><span class="staff-badge">${escapeHtml(state.me.user.role)}</span></div></div><div class="dashboard-header-actions"><button class="small-button sidebar-toggle" type="button" data-sidebar-toggle aria-controls="dashboard-sidebar" aria-expanded="${!state.sidebarCollapsed}" aria-label="${state.sidebarCollapsed ? "Expand" : "Collapse"} dashboard navigation">${state.sidebarCollapsed ? "☰" : "⇤"}<span>${state.sidebarCollapsed ? "Expand menu" : "Collapse menu"}</span></button><button class="small-button" type="button" data-action="logout">Sign out</button></div></div><div class="dashboard-layout${state.sidebarCollapsed ? " sidebar-collapsed" : ""}" id="dashboard-layout"><aside class="dashboard-sidebar" id="dashboard-sidebar"><a class="dashboard-brand" href="/" aria-label="Lumora Logistics home"><span class="brand-mark"><svg viewBox="0 0 42 42" aria-hidden="true"><path d="M7 29.5 18.7 8l5.1 9.2 4.1-7.5L37 29.5H7Z"/><path d="M13.2 29.5 21 15l8.4 14.5M12 34h18"/></svg></span><span class="brand-name">LUMORA<span>LOGISTICS</span></span></a><span class="dashboard-sidebar-label">WORKSPACE</span><nav aria-label="Dashboard navigation">${dashboardTabs.map(([key, glyph, label]) => `<button type="button" data-dashboard-tab="${key}" class="${state.dashboardTab === key ? "active" : ""}" aria-label="${label}" title="${label}"><span class="dashboard-nav-icon">${glyph}</span><span class="dashboard-nav-label">${label}</span></button>`).join("")}</nav></aside><div class="dashboard-content"><div class="loading-state"><span class="spinner"></span> Loading staff workspace…</div></div></div></div></div></section>`;
  const workspace = $("[data-dashboard-workspace]");
  workspace.addEventListener("click", event => {
    const toggle = event.target.closest("[data-sidebar-toggle]");
    if (toggle) {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      $("#dashboard-layout").classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
      toggle.setAttribute("aria-expanded", String(!state.sidebarCollapsed));
      toggle.setAttribute("aria-label", `${state.sidebarCollapsed ? "Expand" : "Collapse"} dashboard navigation`);
      toggle.innerHTML = `${state.sidebarCollapsed ? "☰" : "⇤"}<span>${state.sidebarCollapsed ? "Expand menu" : "Collapse menu"}</span>`;
      return;
    }
    const tabButton = event.target.closest("[data-dashboard-tab]");
    if (!tabButton) return;
    state.dashboardTab = tabButton.dataset.dashboardTab;
    $$(".dashboard-sidebar [data-dashboard-tab]").forEach(button => button.classList.toggle("active", button.dataset.dashboardTab === state.dashboardTab));
    renderDashboardContent();
  });
  try {
    state.adminData = await api("/api/admin/data");
    state.overview = await api("/api/admin/overview");
    renderDashboardContent();
  } catch (error) {
    $(".dashboard-content").innerHTML = empty(error.message, "!");
  }
}
function renderDashboardContent() {
  const content = $(".dashboard-content");
  if (!content) return;
  const tab = state.dashboardTab;
  if (tab === "overview") {
    const { counts, activity } = state.overview;
    content.innerHTML = `<div class="dashboard-stats">${[["Partners",counts.partners],["Gallery images",counts.gallery],["Events",counts.events],["Pending reviews",counts.pendingReviews]].map(([label,value]) => `<div class="glass-card dashboard-stat"><strong>${escapeHtml(value)}</strong><span>${label}</span></div>`).join("")}</div><div class="dashboard-shortcuts"><button class="glass-card dashboard-shortcut" type="button" data-dashboard-tab="partners"><span>◎</span><strong>Manage partners</strong><small>Update the public partners section</small><b>↗</b></button><button class="glass-card dashboard-shortcut" type="button" data-dashboard-tab="gallery"><span>▧</span><strong>Manage gallery</strong><small>Update photos shown on the website</small><b>↗</b></button></div><div class="glass-card activity-card"><div class="management-header"><h3>Recent dashboard activity</h3><span class="staff-badge">${activity.length} recent changes</span></div>${activity.length ? activity.map(item => `<div class="activity-row"><span><strong>${escapeHtml(item.username)}</strong> ${escapeHtml(item.action)} ${escapeHtml(item.entity)} · ${escapeHtml(item.title)}</span><small>${escapeHtml(dateText(item.created_at))}</small></div>`).join("") : empty("Staff changes will appear here as your team manages the website.")}</div>`;
  } else if (["gallery", "events", "partners"].includes(tab)) content.innerHTML = managementSection(tab);
  else if (tab === "reviews") content.innerHTML = reviewsManagement();
  else if (tab === "settings") content.innerHTML = settingsManagement();
  else if (tab === "staff") content.innerHTML = staffManagement();
  bindDashboardEvents();
}
const fieldDef = {
  gallery: [["image","Image URL or uploaded image","text"],["title","Image title","text"],["description","Description","text"],["category","Category","select"],["featured","Feature on homepage","checkbox"]],
  events: [["name","Event name","text"],["date","Date and time","datetime-local"],["departure","Departure location","text"],["destination","Destination","text"],["server","Server","text"],["distance","Estimated distance","text"],["description","Description","textarea"],["banner","Banner image URL","text"],["truckersmp_url","TruckersMP event link","url"],["rsvp_url","Discord RSVP link","url"]],
  partners: [["name","Partner name","text"],["description","Short description","textarea"],["logo","Partner logo URL","url"],["discord_url","Discord invitation URL","url"],["website_url","Website URL (optional)","url"],["enabled","Visible on public website","checkbox"]],
};
function entityForm(entity, item = null) {
  const fields = fieldDef[entity];
  const values = item || {};
  return `<form class="admin-form" data-entity-form="${entity}" data-id="${item?.id || ""}">${fields.map(([name, label, type]) => {
    const full = type === "textarea" || name === "image" || name === "banner";
    let value = values[name] ?? "";
    if (type === "datetime-local" && value) value = new Date(value).toISOString().slice(0,16);
    if (type === "checkbox") return `<label class="field full" style="flex-direction:row;align-items:center"><input name="${name}" type="checkbox" ${(values[name] ?? (name === "enabled")) ? "checked" : ""} style="width:auto"> <span>${escapeHtml(label)}</span></label>`;
    const input = type === "select" ? `<select name="${name}">${["Convoys","Trucks","Events","Community"].map(option => `<option value="${option}" ${(value || "Convoys") === option ? "selected" : ""}>${option}</option>`).join("")}</select>` : type === "textarea" ? `<textarea name="${name}" ${name === "description" ? "required" : ""}>${escapeHtml(value)}</textarea>` : `<input name="${name}" type="${type}" value="${escapeHtml(value)}" ${["name","date","departure","destination","server","distance"].includes(name) ? "required" : ""} ${type === "url" ? 'placeholder="https://..."' : ""}>`;
    return `<div class="field ${full ? "full" : ""}"><label>${escapeHtml(label)}</label>${input}</div>`;
  }).join("")}${["gallery","events","partners"].includes(entity) ? `<div class="field full"><label>${entity === "partners" ? "Or upload a partner logo" : "Or upload an image"}</label><input name="upload" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></div>` : ""}<div class="admin-form-actions"><button class="button button-primary" type="submit">${item ? "Save changes" : `Add ${entity.slice(0,-1)}`}</button>${item ? `<button class="small-button" type="button" data-cancel-edit>Cancel</button>` : ""}</div></form>`;
}
function managementSection(entity) {
  const items = state.adminData[entity];
  const title = entity[0].toUpperCase() + entity.slice(1);
  const rows = items.map((item, index) => {
    const name = entity === "gallery" ? item.title || item.description || "Gallery photo" : item.name || "Untitled";
    const summary = entity === "gallery" ? `${item.category}${item.featured ? " · Featured" : ""}${item.description ? ` · ${item.description}` : ""}` : entity === "events" ? dateText(item.date) : item.description;
    return `<div class="admin-row"><div><strong>${escapeHtml(name)}</strong><small>${escapeHtml(summary)}${entity === "partners" ? ` · ${item.enabled ? "Visible" : "Hidden"}` : ""}</small></div><div class="admin-actions">${["gallery","partners"].includes(entity) ? `<button type="button" class="small-button" data-move-item="${entity}" data-id="${item.id}" data-direction="-1" aria-label="Move up" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" class="small-button" data-move-item="${entity}" data-id="${item.id}" data-direction="1" aria-label="Move down" ${index === items.length - 1 ? "disabled" : ""}>↓</button>` : ""}${entity === "partners" ? `<button type="button" class="small-button" data-toggle-partner="${item.id}" data-enabled="${item.enabled ? "true" : "false"}">${item.enabled ? "Disable" : "Enable"}</button>` : ""}<button type="button" class="small-button" data-edit="${entity}" data-id="${item.id}">Edit</button><button type="button" class="small-button danger" data-delete="${entity}" data-id="${item.id}">Delete</button></div></div>`;
  }).join("");
  return `<div class="glass-card management-card"><div class="management-header"><h3>${title} management</h3><span class="staff-badge">${items.length} ${items.length === 1 ? "item" : "items"}</span></div>${entityForm(entity)}<div class="admin-list">${rows || empty(`No ${entity} added yet.`)}</div></div>`;
}
function reviewsManagement() {
  const reviews = state.adminData.reviews;
  return `<div class="glass-card management-card"><div class="management-header"><h3>Review moderation</h3><span class="staff-badge">${reviews.filter(r => r.status === "pending").length} awaiting approval</span></div><div class="admin-list">${reviews.length ? reviews.map(item => `<div class="admin-row"><div><strong>${escapeHtml(item.username)} · <span class="stars">${"★".repeat(item.rating)}</span></strong><small>${escapeHtml(item.review)}<br>${escapeHtml(dateText(item.created_at))}</small></div><div class="admin-actions"><span class="status-tag ${item.status}">${escapeHtml(item.status)}</span>${item.status !== "approved" ? `<button class="small-button approve" data-review-status="approved" data-id="${item.id}">Approve</button>` : ""}${item.status !== "rejected" ? `<button class="small-button" data-review-status="rejected" data-id="${item.id}">Reject</button>` : ""}<button class="small-button danger" data-review-delete="${item.id}">Delete</button></div></div>`).join("") : empty("No community reviews have been submitted yet.")}</div></div>`;
}
const settingLabels = { hero_intro:"Homepage introduction", story:"Our story", mission:"Our mission", difference:"What makes us different", community:"Our community", total_drivers:"Total drivers", total_convoys:"Total convoys hosted", total_distance:"Total miles driven", truckersmp_url:"TruckersMP VTC URL", partnership_url:"Partnership application URL" };
function settingsManagement() {
  const settings = state.adminData.settings;
  return `<div class="glass-card management-card"><div class="management-header"><h3>Website settings</h3></div><form class="admin-form" id="settings-form">${Object.entries(settingLabels).map(([key,label]) => `<div class="field ${["hero_intro","story","mission","difference","community"].includes(key) ? "full" : ""}"><label for="setting-${key}">${label}</label>${["hero_intro","story","mission","difference","community"].includes(key) ? `<textarea id="setting-${key}" name="${key}">${escapeHtml(settings[key] || "")}</textarea>` : `<input id="setting-${key}" name="${key}" value="${escapeHtml(settings[key] || "")}" ${key.endsWith("_url") ? 'type="url" placeholder="https://..."' : 'type="text"'} required>`}</div>`).join("")}<div class="admin-form-actions"><button class="button button-primary" type="submit">Save website settings</button></div></form><p style="margin:12px 0 0;color:#8da1b1;font-size:10px">To change which Discord roles can access this dashboard, update <code>AUTHORIZED_ROLES</code> in your server environment.</p></div>`;
}
function staffManagement() {
  const staff = state.overview.staff || [];
  return `<div class="glass-card management-card"><div class="management-header"><h3>Authorised staff</h3><span class="staff-badge">${staff.length} recorded accounts</span></div><p style="color:var(--muted);font-size:11px">Staff members appear here after signing in. Access is granted only to Discord members whose role IDs are configured on the server.</p><div class="staff-list">${staff.length ? staff.map(person => `<div class="admin-row"><div><strong>${escapeHtml(person.username)}</strong><small>Discord account · ${escapeHtml(dateText(person.last_seen))}</small></div><span class="staff-badge">${escapeHtml(person.role)}</span></div>`).join("") : empty("No authorised staff sign-ins recorded yet.")}</div></div>`;
}

function bindPageEvents() {
  $$(".gallery-item").forEach(button => button.addEventListener("click", () => {
    const dialog = $(".lightbox");
    $("img", dialog).src = button.dataset.lightbox;
    $("img", dialog).alt = button.dataset.caption;
    $("p", dialog).textContent = button.dataset.caption;
    dialog.showModal();
  }));
  $$("[data-category]").forEach(button => button.addEventListener("click", () => { state.category = button.dataset.category; render(); }));
  $("#review-sort")?.addEventListener("change", event => { state.reviewSort = event.target.value; render(); });
  $("#review-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $("button[type=submit]", form);
    button.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(form));
      const result = await api("/api/reviews", { method: "POST", body: JSON.stringify(body) });
      form.reset();
      toast(result.message);
    } catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; }
  });
  bindDashboardEvents();
}
function bindDashboardEvents() {
  $$("[data-entity-form]").forEach(form => form.addEventListener("submit", submitEntity));
  $$("[data-edit]").forEach(button => button.addEventListener("click", () => {
    const entity = button.dataset.edit;
    const item = state.adminData[entity].find(record => record.id === Number(button.dataset.id));
    $(".dashboard-content").innerHTML = `<div class="glass-card management-card"><div class="management-header"><h3>Edit ${entity.slice(0,-1)}</h3></div>${entityForm(entity, item)}</div>`;
    bindDashboardEvents();
  }));
  $$("[data-cancel-edit]").forEach(button => button.addEventListener("click", refreshDashboardData));
  $$("[data-move-item]").forEach(button => button.addEventListener("click", async () => {
    const entity = button.dataset.moveItem;
    const items = state.adminData[entity];
    const index = items.findIndex(item => item.id === Number(button.dataset.id));
    const nextIndex = index + Number(button.dataset.direction);
    if (index < 0 || nextIndex < 0 || nextIndex >= items.length) return;
    const ordered = [...items];
    [ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]];
    try {
      await api(`/api/admin/${entity}/order`, { method: "PUT", body: JSON.stringify({ ids: ordered.map(item => item.id) }) });
      toast(`${entity === "gallery" ? "Gallery" : "Partner"} order saved.`);
      await refreshDashboardData();
    } catch (error) { toast(error.message, "error"); }
  }));
  $$("[data-toggle-partner]").forEach(button => button.addEventListener("click", async () => {
    const enabled = button.dataset.enabled !== "true";
    try {
      await api(`/api/admin/partners/${button.dataset.togglePartner}/visibility`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      toast(`Partner ${enabled ? "enabled" : "disabled"}.`);
      await refreshDashboardData();
    } catch (error) { toast(error.message, "error"); }
  }));
  $$("[data-delete]").forEach(button => button.addEventListener("click", async () => {
    if (!confirm("Delete this item? This cannot be undone.")) return;
    try { await api(`/api/admin/${button.dataset.delete}/${button.dataset.id}`, { method: "DELETE" }); toast("Item deleted."); await refreshDashboardData(); }
    catch (error) { toast(error.message, "error"); }
  }));
  $$("[data-review-status]").forEach(button => button.addEventListener("click", async () => {
    try { await api(`/api/admin/reviews/${button.dataset.id}`, { method: "PATCH", body: JSON.stringify({ status: button.dataset.reviewStatus }) }); toast(`Review ${button.dataset.reviewStatus}.`); await refreshDashboardData(); }
    catch (error) { toast(error.message, "error"); }
  }));
  $$("[data-review-delete]").forEach(button => button.addEventListener("click", async () => {
    if (!confirm("Permanently delete this review?")) return;
    try { await api(`/api/admin/reviews/${button.dataset.reviewDelete}`, { method: "DELETE" }); toast("Review deleted."); await refreshDashboardData(); }
    catch (error) { toast(error.message, "error"); }
  }));
  $("#settings-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget));
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
      state.publicData = await api("/api/public");
      applyLinks();
      toast("Website settings saved.");
    } catch (error) { toast(error.message, "error"); }
  });
  $("[data-action=logout]")?.addEventListener("click", async () => {
    try { await api("/auth/logout", { method: "POST", body: "{}" }); location.assign("/"); }
    catch (error) { toast(error.message, "error"); }
  });
}
async function submitEntity(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const entity = form.dataset.entityForm;
  const id = form.dataset.id;
  const formData = new FormData(form);
  const file = formData.get("upload");
  formData.delete("upload");
  const body = Object.fromEntries(formData);
  if (entity === "gallery") body.featured = form.elements.featured.checked;
  if (entity === "partners") body.enabled = form.elements.enabled.checked;
  if (file?.size) {
    const imageForm = new FormData();
    imageForm.append("image", file);
    try {
      const uploaded = await api(`/api/admin/${entity}/upload`, { method: "POST", body: imageForm });
      body[entity === "gallery" ? "image" : entity === "partners" ? "logo" : "banner"] = uploaded.url;
    } catch (error) { toast(error.message, "error"); return; }
  }
  if (entity === "events" && body.date) body.date = new Date(body.date).toISOString();
  try {
    await api(`/api/admin/${entity}${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
    toast(`${entity[0].toUpperCase()}${entity.slice(1,-1)} ${id ? "updated" : "added"}.`);
    await refreshDashboardData();
  } catch (error) { toast(error.message, "error"); }
}
async function refreshDashboardData() {
  try {
    [state.adminData, state.overview, state.publicData] = await Promise.all([api("/api/admin/data"), api("/api/admin/overview"), api("/api/public")]);
    applyLinks();
    renderDashboardContent();
  } catch (error) { toast(error.message, "error"); }
}

document.addEventListener("click", event => {
  const link = event.target.closest("[data-page]");
  if (!link) return;
  event.preventDefault();
  const page = link.dataset.page;
  history.pushState({ page }, "", page === "home" ? "/" : `/?page=${page}`);
  state.category = "All";
  render();
  $(".main-nav").classList.remove("open");
  $(".menu-toggle").setAttribute("aria-expanded", "false");
  window.scrollTo({ top: 0, behavior: "smooth" });
});
window.addEventListener("popstate", render);
$(".menu-toggle").addEventListener("click", () => {
  const nav = $(".main-nav");
  const open = nav.classList.toggle("open");
  $(".menu-toggle").setAttribute("aria-expanded", String(open));
});
$(".lightbox-close").addEventListener("click", () => $(".lightbox").close());
$(".lightbox").addEventListener("click", event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
init();
