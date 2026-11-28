import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  reload,
  getIdToken
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { firebaseConfig, authorizedAdmins, configured } from "./firebase-config.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-storage.js";
import { seedInventory } from "./seed-inventory.js";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[char]));
const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

const DEFAULT_SETTINGS = {
  businessName: "AMC Infotech Solution",
  tagline: "Great laptops deserve a second story. Let’s find yours.",
  announcement: "Good tech. A fresh start.",
  phone: "",
  whatsapp: "",
  email: "",
  whatsappMessage: "Hi AMC Infotech, I am interested in a laptop.",
  address: "Sanjay Place",
  city: "Agra",
  state: "Uttar Pradesh",
  pincode: "",
  openingHours: "Please confirm the exact shop pin and opening hours before visiting.",
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=AMC+Infotech+Solution+Sanjay+Place+Agra",
  mapsEmbedUrl: "https://www.google.com/maps?q=Sanjay%20Place%2C%20Agra&z=15&output=embed",
  instagramUrl: "https://www.instagram.com/macbookhub_/",
  instagramHandle: "@macbookhub_",
  facebookUrl: "",
  youtubeUrl: "",
  linkedinUrl: ""
};

let auth;
let db;
let firebaseStorage;
let products = [];
let siteSettings = { ...DEFAULT_SETTINGS };
let currentView = "overview";
let currentAdminUser = null;

function show(selector, visible) {
  const element = $(selector);
  if (element) element.classList.toggle("admin-hidden", !visible);
}

function notify(message, type = "success") {
  const element = $("#adminNotice");
  element.textContent = message;
  element.className = "admin-notice show" + (type === "error" ? " error" : "");
  window.clearTimeout(notify.timer);
  notify.timer = window.setTimeout(() => element.classList.remove("show"), 5200);
}

function isAuthorizedAdmin(user) {
  const email = (user.email || "").toLowerCase();
  return authorizedAdmins.some(admin =>
    admin.uids.includes(user.uid) && admin.email.toLowerCase() === email
  );
}

function showLogin(message = "") {
  show(".admin-auth-shell", true);
  show("#login", true);
  show("#verify", false);
  show("#setup", false);
  show("#dashboard", false);
  if (message) $("#loginStatus").textContent = message;
}

async function openDashboard(user) {
  if (!isAuthorizedAdmin(user) || !user.emailVerified) {
    showLogin("This account is not an authorized, verified AMC admin.");
    await signOut(auth);
    return;
  }

  await getIdToken(user, true);
  currentAdminUser = user;
  show("#login", false);
  show("#verify", false);
  show("#setup", false);
  show(".admin-auth-shell", false);
  show("#dashboard", true);
  $("#adminIdentity").textContent = user.email || "Verified admin";
  await Promise.all([loadProducts(), loadSiteSettings()]);
  renderDashboard();
}

if (!configured) {
  show("#setup", true);
  show("#login", false);
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  firebaseStorage = getStorage(app);

  onAuthStateChanged(auth, async user => {
    try {
      if (!user) {
        currentAdminUser = null;
        showLogin();
        return;
      }
      if (!isAuthorizedAdmin(user)) {
        showLogin("This Firebase account is not one of the approved AMC admins.");
        await signOut(auth);
        return;
      }
      if (!user.emailVerified) {
        currentAdminUser = null;
        show("#login", false);
        show("#verify", true);
        show("#dashboard", false);
        show("#logout", false);
        $("#verifyEmail").textContent = user.email || "";
        $("#verifyStatus").textContent = "Send the verification email, open its link, then return here and choose “I've verified — check again”.";
        return;
      }
      await openDashboard(user);
    } catch (error) {
      console.error("Admin session error:", error);
      notify("Could not open the admin dashboard: " + error.message, "error");
    }
  });

  $("#loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    $("#loginStatus").textContent = "Signing in…";
    try {
      await signInWithEmailAndPassword(
        auth,
        String(formData.get("email") || "").trim(),
        String(formData.get("password") || "")
      );
    } catch (error) {
      $("#loginStatus").textContent = "Login failed: " + (error.message || "Please check your email and password.");
    }
  });

  $("#resendVerification").addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await sendEmailVerification(user);
      $("#verifyStatus").textContent = "Verification email sent to " + user.email + ". Check your inbox and Spam folder.";
    } catch (error) {
      $("#verifyStatus").textContent = "Could not send email: " + error.message;
    }
  });

  $("#checkVerification").addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user) return showLogin("Your session ended. Please sign in again.");
    try {
      await reload(user);
      const refreshedUser = auth.currentUser;
      if (refreshedUser?.emailVerified) {
        $("#verifyStatus").textContent = "Email verified. Opening your dashboard…";
        await openDashboard(refreshedUser);
      } else {
        $("#verifyStatus").textContent = "Firebase still shows this email as unverified. Open the latest verification email, then check again.";
      }
    } catch (error) {
      $("#verifyStatus").textContent = "Could not check verification: " + error.message;
    }
  });

  $("#verifyLogout").addEventListener("click", () => signOut(auth));
  $("#logout").addEventListener("click", () => signOut(auth));
}

function setView(view) {
  currentView = view;
  const labels = {
    overview: ["Overview", "Good to see you."],
    inventory: ["Inventory", "Your laptop inventory."],
    settings: ["Business profile", "Your store, your details."]
  };
  for (const panel of ["overview", "inventory", "settings"]) {
    $("#" + panel + "Panel").classList.toggle("admin-hidden", panel !== view);
  }
  $$("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  $("#pageBreadcrumb").textContent = labels[view][0];
  $("#pageTitle").textContent = labels[view][1];
  window.scrollTo({ top: 0, behavior: "smooth" });
}

$$("[data-view]").forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));
$$("[data-go]").forEach(button => button.addEventListener("click", () => setView(button.dataset.go)));
$("#overviewAddBtn").addEventListener("click", () => openProductDialog());
$("#addProductButton").addEventListener("click", () => openProductDialog());
$("#refreshBtn").addEventListener("click", async () => {
  await Promise.all([loadProducts(), loadSiteSettings()]);
  renderDashboard();
  notify("Dashboard refreshed from Firebase.");
});

async function loadProducts() {
  try {
    let snapshot = await getDocs(collection(db, "products"));
    const existingIds = new Set(snapshot.docs.map(document => document.id));

    // The original public catalogue was bundled in catalogue.js, not stored in Firestore.
    // Import only missing IDs once, preserving any product an admin has already edited.
    const missingSeedItems = seedInventory.filter(item => !existingIds.has(String(item.id)));
    if (missingSeedItems.length) {
      await Promise.all(missingSeedItems.map(item => {
        const ram = Number.parseInt(String(item.ram || ""), 10) || 8;
        const storage = Number.parseInt(String(item.storage || ""), 10) || 256;
        const qty = Number.isFinite(Number(item.qty)) ? Number(item.qty) : (item.available === false ? 0 : 1);
        const product = {
          brand: item.brand || "Other",
          name: item.name || "Laptop",
          model: item.model || item.id,
          chip: item.chip || item.processor || "Not specified",
          ram,
          storage,
          price: Number(item.price) || 0,
          qty,
          warranty: item.warranty || "Not specified",
          condition: "Refurbished",
          imageUrl: item.imageUrl || "",
          desc: item.desc || "",
          use: Array.isArray(item.use) ? item.use : ["Office", "Students"],
          active: true,
          legacyCatalogueImport: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        return setDoc(doc(db, "products", String(item.id)), product);
      }));
      snapshot = await getDocs(collection(db, "products"));
      notify(missingSeedItems.length + " existing website listings imported into Firebase inventory.");
    }

    products = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
    // Old Firebase documents without an active field remain published by default.
    const legacy = snapshot.docs.filter(document => typeof document.data().active !== "boolean");
    if (legacy.length) {
      await Promise.all(legacy.map(document =>
        updateDoc(doc(db, "products", document.id), { active: true, updatedAt: serverTimestamp() })
      ));
      products = products.map(product => product.active === undefined ? { ...product, active: true } : product);
    }
    renderDashboard();
  } catch (error) {
    console.error("Inventory load error:", error);
    notify("Could not load Firebase inventory: " + error.message, "error");
  }
}

function isPublished(product) {
  return product.active !== false;
}

function stockValue() {
  return products.reduce((sum, product) =>
    sum + Math.max(0, Number(product.price) || 0) * Math.max(0, Number(product.qty) || 0), 0);
}

function updatedTime(product) {
  const value = product.updatedAt || product.createdAt;
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value.seconds) return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function productStatus(product) {
  if (!isPublished(product)) return '<span class="admin-status-pill status-hidden">Hidden</span>';
  if (Number(product.qty) <= 0) return '<span class="admin-status-pill status-out">Out of stock</span>';
  return '<span class="admin-status-pill status-live">Published</span>';
}

const REF_ATLASES = {
  "macbook-air-m1": { file: "/images/products/atlas-air.png", cols: 2, rows: 2, w: 1254, h: 1254, labels: ["Front view", "Closed lid", "Keyboard view", "Left side"], regions: [[0,100,670,520],[670,100,584,520],[0,640,690,560],[690,627,564,573]] },
  "macbook-pro-m1": { file: "/images/products/atlas-pro.png", cols: 2, rows: 2, w: 1254, h: 1254, labels: ["Front view", "Closed lid", "Keyboard view", "Left side"] },
  "macbook-air-m2": { file: "/images/products/atlas-m2.png", cols: 2, rows: 1, w: 1774, h: 887, labels: ["Front view", "Keyboard view"] },
  "dell-latitude-5420": { file: "/images/products/atlas-dell.png", cols: 2, rows: 2, w: 1254, h: 1254, labels: ["Left angle", "Right angle", "Front view", "Rear view"], regions: [[0,0,640,700],[640,0,614,700],[0,710,650,544],[650,710,604,544]] },
  "hp-elitebook-840": { file: "/images/products/atlas-hp.png", cols: 2, rows: 2, w: 1254, h: 1254, labels: ["Front view", "Keyboard detail", "Rear angle", "Left side"], regions: [[0,0,650,627],[650,0,604,627],[0,627,650,627],[650,627,604,627]] },
  "lenovo-thinkpad-t14": { file: "/images/products/atlas-lenovo.png", cols: 2, rows: 2, w: 1254, h: 1254, labels: ["Front view", "Left side", "Rear angle", "Front angle"] }
};

function resolveAtlasKey(product) {
  if (!product) return "macbook-air-m1";
  if (REF_ATLASES[product.id]) return product.id;
  const brand = String(product.brand || "").toLowerCase();
  const name = String(product.name || "").toLowerCase();
  const chip = String(product.chip || "").toLowerCase();
  if (brand === "apple" || name.includes("macbook")) {
    if (chip.includes("m2") || name.includes("m2")) return "macbook-air-m2";
    if (name.includes("pro")) return "macbook-pro-m1";
    return "macbook-air-m1";
  }
  if (brand === "hp" || name.includes("elitebook") || name.includes("hp")) return "hp-elitebook-840";
  if (brand === "lenovo" || name.includes("thinkpad")) return "lenovo-thinkpad-t14";
  return "dell-latitude-5420";
}

function spriteThumbMarkup(atlasKey, index = 0, alt = "") {
  const g = REF_ATLASES[atlasKey] || REF_ATLASES["macbook-air-m1"];
  const idx = index % g.labels.length;
  const region = g.regions?.[idx] || [
    (idx % g.cols) * (g.w / g.cols),
    Math.floor(idx / g.cols) * (g.h / g.rows),
    g.w / g.cols,
    g.h / g.rows
  ];
  const [x, y, rw, rh] = region;
  const ratio = rw / rh;
  return '<span class="admin-photo-sprite"><span class="admin-photo-crop" style="--photo-ratio:' + ratio + ';aspect-ratio:' + rw + '/' + rh + '">' +
    '<img src="' + g.file + '" alt="' + esc(alt || g.labels[idx]) + '" loading="lazy" style="width:' + (g.w / rw * 100) + '%;height:' + (g.h / rh * 100) + '%;left:' + (-x / rw * 100) + '%;top:' + (-y / rh * 100) + '%">' +
    '</span></span>';
}

function getUploadedPhotos(product) {
  const list = [];
  if (product?.imageUrl) list.push(product.imageUrl);
  if (Array.isArray(product?.galleryImages)) {
    for (const url of product.galleryImages) {
      if (url && !list.includes(url)) list.push(url);
    }
  }
  return list;
}

function productThumb(product) {
  const uploaded = getUploadedPhotos(product);
  if (uploaded.length) {
    return '<img src="' + esc(uploaded[0]) + '" alt="' + esc(product.name || "Laptop") + '" loading="lazy">';
  }
  return spriteThumbMarkup(resolveAtlasKey(product), 0, product.name || "Laptop");
}

function productNameCell(product, clickablePhotos = false) {
  const thumbInner = productThumb(product);
  const thumbHtml = clickablePhotos
    ? '<button type="button" class="admin-product-thumb-btn" data-edit-photos="' + esc(product.id) + '" title="Manage Featured & Gallery photos">' + thumbInner + '</button>'
    : '<span class="admin-product-thumb-btn" aria-hidden="true">' + thumbInner + '</span>';
  return '<div class="admin-product-cell">' + thumbHtml +
    '<span><strong>' + esc(product.name || "Untitled laptop") + '</strong><small>' +
    esc(product.brand || "Laptop") + (product.model ? " · " + esc(product.model) : "") +
    '</small></span></div>';
}

function productGalleryCell(product) {
  const uploaded = getUploadedPhotos(product);
  if (uploaded.length) {
    const extra = uploaded.slice(1);
    const previewList = extra.length ? extra : uploaded;
    const shown = previewList.slice(0, 3);
    const remaining = previewList.length - shown.length;
    const thumbs = shown.map((url, idx) =>
      '<span class="admin-gallery-mini"><img src="' + esc(url) + '" alt="Gallery ' + (idx + 1) + '" loading="lazy"></span>'
    ).join("") + (remaining > 0 ? '<span class="admin-gallery-more">+' + remaining + '</span>' : '');
    const metaText = extra.length
      ? "Uploaded · 1 featured + " + extra.length + " gallery"
      : "Uploaded · Featured photo only";
    return '<button type="button" class="admin-gallery-cell-btn" data-edit-photos="' + esc(product.id) + '" title="Click to manage photos">' +
      '<div class="admin-gallery-strip">' + thumbs + '</div>' +
      '<span class="admin-gallery-mini-meta uploaded">' + metaText + '</span>' +
      '</button>';
  }

  const atlasKey = resolveAtlasKey(product);
  const g = REF_ATLASES[atlasKey];
  const extraCount = Math.max(0, g.labels.length - 1);
  const shownIndexes = g.labels.slice(1, 4).map((_, i) => i + 1);
  const thumbs = shownIndexes.map(idx =>
    '<span class="admin-gallery-mini">' + spriteThumbMarkup(atlasKey, idx, g.labels[idx]) + '</span>'
  ).join("");
  return '<button type="button" class="admin-gallery-cell-btn" data-edit-photos="' + esc(product.id) + '" title="Click to upload actual laptop photos">' +
    '<div class="admin-gallery-strip">' + thumbs + '</div>' +
    '<span class="admin-gallery-mini-meta">Default (' + (extraCount + 1) + ') · Upload photos →</span>' +
    '</button>';
}

function renderDashboard() {
  $("#metricTotal").textContent = products.length.toLocaleString("en-IN");
  $("#metricLive").textContent = products.filter(isPublished).length.toLocaleString("en-IN");
  $("#metricHidden").textContent = products.filter(product => !isPublished(product)).length.toLocaleString("en-IN");
  $("#metricValue").textContent = money(stockValue());
  $("#navInventoryCount").textContent = products.length.toLocaleString("en-IN");
  renderRecent();
  renderInventory();
}

function renderRecent() {
  const recent = [...products].sort((a, b) => updatedTime(b) - updatedTime(a)).slice(0, 6);
  $("#recentRows").innerHTML = recent.map(product => `
    <tr>
      <td>${productNameCell(product, false)}</td>
      <td>${esc(product.ram || "—")} GB / ${esc(product.storage || "—")} GB<br><small>${esc(product.chip || "Processor not set")}</small></td>
      <td><strong>${money(product.price)}</strong></td>
      <td>${productStatus(product)}</td>
    </tr>
  `).join("");
  $("#recentEmpty").classList.toggle("admin-hidden", products.length > 0);
}

function renderInventory() {
  const search = ($("#inventorySearch")?.value || "").trim().toLowerCase();
  const filter = $("#inventoryFilter")?.value || "all";
  const filtered = products.filter(product => {
    const haystack = [product.name, product.model, product.brand, product.chip].join(" ").toLowerCase();
    if (search && !haystack.includes(search)) return false;
    if (filter === "published" && !isPublished(product)) return false;
    if (filter === "hidden" && isPublished(product)) return false;
    if (filter === "out" && Number(product.qty) > 0) return false;
    return true;
  }).sort((a, b) => updatedTime(b) - updatedTime(a));

  $("#inventoryCount").textContent = filtered.length + " of " + products.length + " listings";
  $("#productRows").innerHTML = filtered.map(product => `
    <tr>
      <td>${productNameCell(product, true)}</td>
      <td>${productGalleryCell(product)}</td>
      <td>${esc(product.ram || "—")} GB RAM · ${esc(product.storage || "—")} GB<br><small>${esc(product.chip || "Processor not set")} · ${esc(product.condition || "Condition not set")}</small></td>
      <td><strong>${Number(product.qty || 0).toLocaleString("en-IN")}</strong></td>
      <td><strong>${money(product.price)}</strong></td>
      <td>${productStatus(product)}</td>
      <td><div class="admin-row-actions">
        <button type="button" class="admin-mini-btn" data-edit="${esc(product.id)}">Edit</button>
        <button type="button" class="admin-mini-btn" data-toggle="${esc(product.id)}">${isPublished(product) ? "Hide" : "Publish"}</button>
        <button type="button" class="admin-mini-btn danger" data-delete="${esc(product.id)}">Delete</button>
      </div></td>
    </tr>
  `).join("");
  $("#inventoryEmpty").classList.toggle("admin-hidden", filtered.length > 0);
}

$("#inventorySearch").addEventListener("input", renderInventory);
$("#inventoryFilter").addEventListener("change", renderInventory);

$("#productRows").addEventListener("click", async event => {
  const button = event.target.closest("button[data-edit],button[data-edit-photos],button[data-toggle],button[data-delete]");
  if (!button) return;
  const id = button.dataset.edit || button.dataset.editPhotos || button.dataset.toggle || button.dataset.delete;
  const product = products.find(item => item.id === id);
  if (!product) return;

  if (button.dataset.editPhotos) {
    openProductDialog(product, 3);
    return;
  }

  if (button.dataset.edit) {
    openProductDialog(product, 1);
    return;
  }

  if (button.dataset.toggle) {
    try {
      await updateDoc(doc(db, "products", id), { active: !isPublished(product), updatedAt: serverTimestamp() });
      await loadProducts();
      notify(isPublished({ active: !isPublished(product) }) ? "Listing published to the website." : "Listing hidden from the public shop.");
    } catch (error) {
      notify("Could not update listing: " + error.message, "error");
    }
    return;
  }

  if (button.dataset.delete && window.confirm("Delete “" + (product.name || "this laptop") + "” permanently? This cannot be undone.")) {
    try {
      await deleteDoc(doc(db, "products", id));
      await loadProducts();
      notify("Laptop removed from inventory and the public shop.");
    } catch (error) {
      notify("Could not delete listing: " + error.message, "error");
    }
  }
});

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TOTAL_STEPS = 4;
const STEP_LABELS = {
  1: "STEP 1 OF 4 · LAPTOP BASICS",
  2: "STEP 2 OF 4 · SPECS & PRICING",
  3: "STEP 3 OF 4 · FEATURED & GALLERY PHOTOS",
  4: "STEP 4 OF 4 · DETAILS & PUBLISH"
};

let currentProductStep = 1;
let isEditingProduct = false;
let editingProductRef = null;
let featuredImageState = { url: "", file: null, objectUrl: "" };
let galleryItems = []; // Array<{ type: "existing" | "new", url: string, file?: File, name?: string }>
let isSavingProduct = false;

function currentDraftForAtlas() {
  const form = $("#productForm");
  return {
    id: editingProductRef?.id || "",
    brand: String(form.elements.namedItem("brand")?.value || editingProductRef?.brand || ""),
    name: String(form.elements.namedItem("name")?.value || editingProductRef?.name || ""),
    chip: String(form.elements.namedItem("chip")?.value || editingProductRef?.chip || "")
  };
}

function setFormFeedback(message = "", isError = false) {
  const el = $("#productFormStatus");
  el.textContent = message;
  el.classList.toggle("error", Boolean(isError));
}

function revokePreviewUrls() {
  if (featuredImageState.objectUrl) {
    URL.revokeObjectURL(featuredImageState.objectUrl);
    featuredImageState.objectUrl = "";
  }
  for (const item of galleryItems) {
    if (item.type === "new" && item.url) URL.revokeObjectURL(item.url);
  }
}

function validateImageFile(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return "Use a JPG, PNG, WEBP or AVIF image.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "“" + file.name + "” is larger than 8 MB. Choose a smaller photo.";
  }
  return "";
}

function renderFeaturedImage() {
  const preview = $("#featuredImagePreview");
  const fallbackSprite = $("#featuredFallbackSprite");
  const empty = $("#featuredImageEmpty");
  const removeBtn = $("#removeFeaturedImage");
  const label = $("#featuredImageLabel");
  const tag = $("#featuredSourceTag");
  const activeUrl = featuredImageState.objectUrl || featuredImageState.url;

  if (activeUrl) {
    preview.src = activeUrl;
    preview.hidden = false;
    fallbackSprite.hidden = true;
    fallbackSprite.innerHTML = "";
    empty.hidden = true;
    removeBtn.classList.remove("admin-hidden");
    tag.textContent = featuredImageState.file ? "New primary photo" : "Uploaded primary photo";
    label.textContent = featuredImageState.file
      ? "Selected: " + featuredImageState.file.name
      : "Current saved featured photo";
  } else if (isEditingProduct) {
    const atlasKey = resolveAtlasKey(currentDraftForAtlas());
    preview.removeAttribute("src");
    preview.hidden = true;
    fallbackSprite.innerHTML = spriteThumbMarkup(atlasKey, 0, "Default reference photo");
    fallbackSprite.hidden = false;
    empty.hidden = true;
    removeBtn.classList.add("admin-hidden");
    tag.textContent = "Default website photo";
    label.textContent = "Showing default photo on website — upload an actual photo above to replace it.";
  } else {
    preview.removeAttribute("src");
    preview.hidden = true;
    fallbackSprite.hidden = true;
    fallbackSprite.innerHTML = "";
    empty.hidden = false;
    removeBtn.classList.add("admin-hidden");
    tag.textContent = "Primary photo";
    label.textContent = "Tip: Use a clean front-view photo of the laptop.";
  }
}

function renderGalleryGrid() {
  const grid = $("#productGalleryGrid");
  const emptyNote = $("#productGalleryEmpty");
  const countTag = $("#galleryCountTag");
  const defaultsWrap = $("#productGalleryDefaults");
  const defaultsThumbs = $("#productGalleryDefaultThumbs");
  grid.innerHTML = "";

  const total = galleryItems.length;
  countTag.textContent = total === 1 ? "1 gallery photo" : total + " gallery photos";

  galleryItems.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "admin-gallery-card";

    const imgWrap = document.createElement("div");
    imgWrap.className = "admin-gallery-card-img";
    const img = document.createElement("img");
    img.src = item.url;
    img.alt = "Gallery photo " + (index + 1);
    imgWrap.append(img);

    const meta = document.createElement("div");
    meta.className = "admin-gallery-card-tag";
    const badge = document.createElement("span");
    badge.textContent = item.type === "new" ? (item.name || "New photo") : "Saved #" + (index + 1);
    meta.append(badge);

    const actions = document.createElement("div");
    actions.className = "admin-gallery-card-actions";

    const promoteBtn = document.createElement("button");
    promoteBtn.type = "button";
    promoteBtn.textContent = "Set Featured";
    promoteBtn.dataset.promoteGallery = String(index);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "danger";
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", "Remove gallery photo");
    removeBtn.dataset.removeGallery = String(index);

    actions.append(promoteBtn, removeBtn);
    card.append(imgWrap, meta, actions);
    grid.append(card);
  });

  const hasCustomMedia = Boolean(featuredImageState.objectUrl || featuredImageState.url || total > 0);
  if (isEditingProduct && !hasCustomMedia) {
    const atlasKey = resolveAtlasKey(currentDraftForAtlas());
    const g = REF_ATLASES[atlasKey];
    defaultsThumbs.innerHTML = g.labels.slice(1).map((lbl, i) =>
      '<div class="admin-default-thumb-card"><div class="admin-default-thumb-box">' +
      spriteThumbMarkup(atlasKey, i + 1, lbl) +
      '</div><small>' + esc(lbl) + '</small></div>'
    ).join("");
    defaultsWrap.classList.remove("admin-hidden");
    emptyNote.classList.add("admin-hidden");
  } else {
    defaultsWrap.classList.add("admin-hidden");
    defaultsThumbs.innerHTML = "";
    emptyNote.classList.toggle("admin-hidden", total > 0);
  }
}

function syncQuickChips() {
  const form = $("#productForm");
  for (const group of $$("[data-chip-for]")) {
    const fieldName = group.dataset.chipFor;
    const currentVal = String(form.elements.namedItem(fieldName)?.value || "").trim();
    group.querySelectorAll("button[data-chip-value]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.chipValue === currentVal);
    });
  }
}

function getSelectedUseCases() {
  return $$("#useCaseChips button.active").map(btn => btn.dataset.use);
}

function setSelectedUseCases(list) {
  const set = new Set((Array.isArray(list) ? list : String(list || "").split(",")).map(v => v.trim()).filter(Boolean));
  $$("#useCaseChips button").forEach(btn => {
    btn.classList.toggle("active", set.has(btn.dataset.use));
  });
  $("#productForm").elements.namedItem("use").value = [...set].join(", ");
}

function updateSaveButtonLabel() {
  const active = $("#productForm").elements.namedItem("active").checked;
  $("#productSaveBtn").textContent = active ? "Save & Publish" : "Save as Hidden";
}

function updateReviewSummary() {
  const form = $("#productForm");
  const name = String(form.elements.namedItem("name").value || "").trim() || "Untitled laptop";
  const brand = String(form.elements.namedItem("brand").value || "");
  const ram = String(form.elements.namedItem("ram").value || "").trim();
  const storage = String(form.elements.namedItem("storage").value || "").trim();
  const chip = String(form.elements.namedItem("chip").value || "").trim();
  const price = Number(form.elements.namedItem("price").value || 0);
  const qty = Number(form.elements.namedItem("qty").value || 0);

  $("#reviewName").textContent = name;
  const specParts = [
    brand,
    chip,
    ram ? ram + " GB RAM" : "",
    storage ? (Number(storage) === 1024 ? "1 TB SSD" : storage + " GB SSD") : "",
    qty + " in stock"
  ].filter(Boolean);
  $("#reviewSpecs").textContent = specParts.join(" · ");
  $("#reviewPrice").textContent = money(price);

  const featuredUrl = featuredImageState.objectUrl || featuredImageState.url;
  const photoCount = (featuredUrl ? 1 : 0) + galleryItems.length;
  $("#reviewPhotos").textContent = photoCount === 0
    ? (isEditingProduct ? "Default reference photos" : "No photos yet")
    : (featuredUrl ? "1 featured" : "0 featured") + (galleryItems.length ? " + " + galleryItems.length + " gallery" : "");

  const thumb = $("#reviewThumb");
  if (featuredUrl) {
    thumb.innerHTML = '<img src="' + esc(featuredUrl) + '" alt="">';
  } else if (galleryItems[0]?.url) {
    thumb.innerHTML = '<img src="' + esc(galleryItems[0].url) + '" alt="">';
  } else {
    thumb.innerHTML = spriteThumbMarkup(resolveAtlasKey(currentDraftForAtlas()), 0, name);
  }
}

function validateStep(step) {
  const panel = $('[data-step-panel="' + step + '"]');
  if (!panel) return true;
  const fields = [...panel.querySelectorAll("input[required], select[required]")];
  for (const field of fields) {
    if (!field.checkValidity()) {
      field.reportValidity();
      field.focus();
      setFormFeedback("Please fill in the required fields in Step " + step + " before continuing.", true);
      return false;
    }
  }
  setFormFeedback("");
  return true;
}

function setProductStep(step) {
  currentProductStep = Math.max(1, Math.min(TOTAL_STEPS, step));
  $$("[data-step-panel]").forEach(panel => {
    panel.classList.toggle("admin-hidden", Number(panel.dataset.stepPanel) !== currentProductStep);
  });
  $$("[data-step-target]").forEach(tab => {
    const num = Number(tab.dataset.stepTarget);
    const active = num === currentProductStep;
    tab.classList.toggle("active", active);
    tab.classList.toggle("done", num < currentProductStep);
    if (active) tab.setAttribute("aria-current", "step");
    else tab.removeAttribute("aria-current");
  });

  $("#productStepIndicator").textContent = STEP_LABELS[currentProductStep];
  $("#productStepBar").style.width = (currentProductStep / TOTAL_STEPS * 100) + "%";

  $("#productPrevStep").classList.toggle("admin-hidden", currentProductStep === 1);
  $("#productNextStep").classList.toggle("admin-hidden", currentProductStep === TOTAL_STEPS);
  $("#productSaveBtn").classList.toggle("admin-hidden", currentProductStep !== TOTAL_STEPS);
  $("#productQuickSave").classList.toggle("admin-hidden", !isEditingProduct || currentProductStep === TOTAL_STEPS);

  if (currentProductStep === 1) $("#productNextStep").textContent = "Next: Specs & Price →";
  if (currentProductStep === 2) $("#productNextStep").textContent = "Next: Photos →";
  if (currentProductStep === 3) {
    renderFeaturedImage();
    renderGalleryGrid();
    $("#productNextStep").textContent = "Next: Details & Publish →";
  }
  if (currentProductStep === 4) {
    updateReviewSummary();
    updateSaveButtonLabel();
  }
}

function setFeaturedFile(file) {
  if (!file) return;
  const err = validateImageFile(file);
  if (err) {
    setFormFeedback(err, true);
    return;
  }
  if (featuredImageState.objectUrl) URL.revokeObjectURL(featuredImageState.objectUrl);
  featuredImageState = {
    url: "",
    file,
    objectUrl: URL.createObjectURL(file)
  };
  renderFeaturedImage();
  renderGalleryGrid();
  setFormFeedback("Featured image ready to upload.");
}

function addGalleryFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  let added = 0;
  for (const file of files) {
    const err = validateImageFile(file);
    if (err) {
      setFormFeedback(err, true);
      continue;
    }
    galleryItems.push({
      type: "new",
      file,
      name: file.name,
      url: URL.createObjectURL(file)
    });
    added++;
  }
  renderGalleryGrid();
  if (added > 0) {
    setFormFeedback(added + (added === 1 ? " gallery photo added." : " gallery photos added."));
  }
}

// Step navigation & helper interactions
$$("[data-step-target]").forEach(tab => {
  tab.addEventListener("click", () => {
    const target = Number(tab.dataset.stepTarget);
    if (target > currentProductStep) {
      for (let s = currentProductStep; s < target; s++) {
        if (!validateStep(s)) {
          setProductStep(s);
          return;
        }
      }
    }
    setProductStep(target);
  });
});

$("#productNextStep").addEventListener("click", () => {
  if (!validateStep(currentProductStep)) return;
  setProductStep(currentProductStep + 1);
});

$("#productPrevStep").addEventListener("click", () => {
  setFormFeedback("");
  setProductStep(currentProductStep - 1);
});

$("#productQuickSave").addEventListener("click", () => {
  for (const s of [1, 2]) {
    if (!validateStep(s)) {
      setProductStep(s);
      return;
    }
  }
  $("#productForm").requestSubmit();
});

// RAM & Storage quick-select chips
$$("[data-chip-for]").forEach(group => {
  group.addEventListener("click", event => {
    const btn = event.target.closest("button[data-chip-value]");
    if (!btn) return;
    const input = $("#productForm").elements.namedItem(group.dataset.chipFor);
    if (input) {
      input.value = btn.dataset.chipValue;
      syncQuickChips();
    }
  });
});

$("#productForm").elements.namedItem("ram").addEventListener("input", syncQuickChips);
$("#productForm").elements.namedItem("storage").addEventListener("input", syncQuickChips);

// Auto-suggest OS when picking brand if OS is empty
$("#productForm").elements.namedItem("brand").addEventListener("change", event => {
  const osField = $("#productForm").elements.namedItem("os");
  if (!osField.value.trim() || osField.dataset.auto === "1") {
    osField.value = event.currentTarget.value === "Apple" ? "macOS" : "Windows";
    osField.dataset.auto = "1";
  }
});
$("#productForm").elements.namedItem("os").addEventListener("input", event => {
  event.currentTarget.dataset.auto = "0";
});

// Use case interactive chips
$("#useCaseChips").addEventListener("click", event => {
  const btn = event.target.closest("button[data-use]");
  if (!btn) return;
  btn.classList.toggle("active");
  $("#productForm").elements.namedItem("use").value = getSelectedUseCases().join(", ");
});

$("#productForm").elements.namedItem("active").addEventListener("change", updateSaveButtonLabel);

// Featured image picker + drag & drop
$("#featuredImageInput").addEventListener("change", event => {
  const file = event.currentTarget.files?.[0];
  if (file) setFeaturedFile(file);
  event.currentTarget.value = "";
});

$("#removeFeaturedImage").addEventListener("click", () => {
  if (featuredImageState.objectUrl) URL.revokeObjectURL(featuredImageState.objectUrl);
  featuredImageState = { url: "", file: null, objectUrl: "" };
  renderFeaturedImage();
  renderGalleryGrid();
  setFormFeedback("Uploaded featured image removed.");
});

// Gallery multi-image picker + promote/remove actions
$("#galleryImagesInput").addEventListener("change", event => {
  addGalleryFiles(event.currentTarget.files);
  event.currentTarget.value = "";
});

$("#productGalleryGrid").addEventListener("click", event => {
  const removeBtn = event.target.closest("[data-remove-gallery]");
  if (removeBtn) {
    const idx = Number(removeBtn.dataset.removeGallery);
    const [removed] = galleryItems.splice(idx, 1);
    if (removed?.type === "new" && removed.url) URL.revokeObjectURL(removed.url);
    renderGalleryGrid();
    return;
  }

  const promoteBtn = event.target.closest("[data-promote-gallery]");
  if (promoteBtn) {
    const idx = Number(promoteBtn.dataset.promoteGallery);
    const [picked] = galleryItems.splice(idx, 1);
    if (!picked) return;

    // Move previous featured photo back into the gallery so nothing is lost
    const prevFeaturedUrl = featuredImageState.objectUrl || featuredImageState.url;
    if (prevFeaturedUrl) {
      galleryItems.unshift(
        featuredImageState.file
          ? { type: "new", file: featuredImageState.file, name: featuredImageState.file.name, url: featuredImageState.objectUrl }
          : { type: "existing", url: featuredImageState.url }
      );
    }

    if (picked.type === "new") {
      featuredImageState = { url: "", file: picked.file, objectUrl: picked.url };
    } else {
      featuredImageState = { url: picked.url, file: null, objectUrl: "" };
    }
    renderFeaturedImage();
    renderGalleryGrid();
    setFormFeedback("Updated Featured Image.");
  }
});

// Drag & drop support for both upload dropzones
function wireDropzone(selector, onFiles) {
  const zone = $(selector);
  if (!zone) return;
  for (const evt of ["dragenter", "dragover"]) {
    zone.addEventListener(evt, e => {
      e.preventDefault();
      zone.classList.add("dragover");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    zone.addEventListener(evt, e => {
      e.preventDefault();
      zone.classList.remove("dragover");
    });
  }
  zone.addEventListener("drop", e => {
    const files = e.dataTransfer?.files;
    if (files?.length) onFiles(files);
  });
}
wireDropzone("#featuredDropzone", files => setFeaturedFile(files[0]));
wireDropzone("#galleryDropzone", files => addGalleryFiles(files));

function openProductDialog(product = null, startStep = 1) {
  revokePreviewUrls();
  const form = $("#productForm");
  form.reset();
  isEditingProduct = Boolean(product);
  editingProductRef = product || null;
  isSavingProduct = false;

  form.elements.namedItem("id").value = product?.id || "";
  form.elements.namedItem("imageUrl").value = product?.imageUrl || "";
  form.elements.namedItem("active").checked = product ? isPublished(product) : true;

  $("#productDialogTitle").textContent = product ? "Edit laptop" : "Add a laptop";
  $("#productDialogSubtitle").textContent = product
    ? "Jump to any step to update pricing, photos, or unit details."
    : "Follow 4 quick steps to add a laptop to your live shop.";
  setFormFeedback("");

  const existingFeatured = product?.imageUrl || (Array.isArray(product?.galleryImages) ? product.galleryImages[0] : "") || "";
  const existingGallery = Array.isArray(product?.galleryImages)
    ? product.galleryImages.filter(url => url && url !== existingFeatured)
    : [];

  featuredImageState = { url: existingFeatured, file: null, objectUrl: "" };
  galleryItems = existingGallery.map(url => ({ type: "existing", url }));

  if (product) {
    for (const key of ["brand", "name", "model", "chip", "ram", "storage", "price", "qty", "condition", "warranty", "desc", "screen", "os", "batteryHealth", "cycleCount", "serialNumber", "repairs", "accessories", "returnPolicy"]) {
      const field = form.elements.namedItem(key);
      if (field) field.value = product[key] ?? "";
    }
    form.elements.namedItem("os").dataset.auto = product.os ? "0" : "1";
    setSelectedUseCases(product.use || []);
    const hasAdvanced = ["screen", "os", "batteryHealth", "cycleCount", "serialNumber", "repairs", "accessories", "returnPolicy"]
      .some(key => Boolean(String(product[key] || "").trim()));
    $("#advancedSpecsDetails").open = hasAdvanced;
  } else {
    form.elements.namedItem("qty").value = "1";
    form.elements.namedItem("condition").value = "Excellent";
    form.elements.namedItem("os").value = "macOS";
    form.elements.namedItem("os").dataset.auto = "1";
    setSelectedUseCases(["Students", "Office", "Programming"]);
    $("#advancedSpecsDetails").open = false;
  }

  renderFeaturedImage();
  renderGalleryGrid();
  syncQuickChips();
  updateSaveButtonLabel();
  setProductStep(startStep);
  $("#productDialog").showModal();
}

function closeProductDialog() {
  $("#productDialog").close();
}
$("#productDialog").addEventListener("close", revokePreviewUrls);
$("#closeProductDialog").addEventListener("click", closeProductDialog);
$("#cancelProduct").addEventListener("click", closeProductDialog);
$("#productForm").addEventListener("keydown", event => {
  if (event.key === "Enter" && event.target.tagName !== "TEXTAREA" && event.target.tagName !== "BUTTON" && currentProductStep < TOTAL_STEPS) {
    event.preventDefault();
    if (validateStep(currentProductStep)) setProductStep(currentProductStep + 1);
  }
});

async function uploadImageToStorage(productId, prefix, file) {
  const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "product-image";
  const imageRef = storageRef(firebaseStorage, "product-images/" + productId + "/" + prefix + "-" + Date.now() + "-" + safeFileName);
  const uploaded = await uploadBytes(imageRef, file, { contentType: file.type });
  return getDownloadURL(uploaded.ref);
}

$("#productForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (isSavingProduct) return;
  for (const s of [1, 2]) {
    if (!validateStep(s)) {
      setProductStep(s);
      return;
    }
  }

  const form = event.currentTarget;
  const data = new FormData(form);
  const id = String(data.get("id") || "laptop-" + crypto.randomUUID());

  const product = {
    brand: String(data.get("brand") || "Other"),
    name: String(data.get("name") || "").trim(),
    model: String(data.get("model") || "").trim(),
    chip: String(data.get("chip") || "").trim(),
    ram: Number(data.get("ram")),
    storage: Number(data.get("storage")),
    price: Number(data.get("price")),
    qty: Number(data.get("qty")),
    warranty: String(data.get("warranty") || "Not specified").trim() || "Not specified",
    condition: String(data.get("condition") || "Refurbished"),
    imageUrl: "",
    galleryImages: [],
    screen: String(data.get("screen") || "").trim(),
    os: String(data.get("os") || "").trim(),
    batteryHealth: String(data.get("batteryHealth") || "").trim(),
    cycleCount: String(data.get("cycleCount") || "").trim(),
    serialNumber: String(data.get("serialNumber") || "").trim(),
    repairs: String(data.get("repairs") || "").trim(),
    accessories: String(data.get("accessories") || "").trim(),
    returnPolicy: String(data.get("returnPolicy") || "").trim(),
    desc: String(data.get("desc") || "").trim(),
    active: form.elements.namedItem("active").checked,
    use: getSelectedUseCases(),
    updatedAt: serverTimestamp()
  };

  if (!product.name || !product.model || !product.chip || !Number.isFinite(product.price) || !Number.isFinite(product.qty)) {
    setProductStep(1);
    setFormFeedback("Please complete the required basic details.", true);
    return;
  }

  isSavingProduct = true;
  $("#productSaveBtn").disabled = true;
  $("#productQuickSave").disabled = true;

  try {
    let finalFeaturedUrl = featuredImageState.url || "";
    if (featuredImageState.file) {
      setFormFeedback("Uploading featured image…");
      finalFeaturedUrl = await uploadImageToStorage(id, "featured", featuredImageState.file);
    }

    const finalGalleryOnly = [];
    const newGalleryFiles = galleryItems.filter(item => item.type === "new");
    let uploadedCount = 0;

    for (const item of galleryItems) {
      if (item.type === "existing" && item.url) {
        finalGalleryOnly.push(item.url);
      } else if (item.type === "new" && item.file) {
        uploadedCount++;
        setFormFeedback("Uploading gallery photo " + uploadedCount + " of " + newGalleryFiles.length + "…");
        const url = await uploadImageToStorage(id, "gallery-" + uploadedCount, item.file);
        finalGalleryOnly.push(url);
      }
    }

    const combined = [];
    if (finalFeaturedUrl) combined.push(finalFeaturedUrl);
    for (const url of finalGalleryOnly) {
      if (url && !combined.includes(url)) combined.push(url);
    }

    product.imageUrl = combined[0] || "";
    product.galleryImages = combined;

    setFormFeedback("Saving laptop to Firebase…");
    const payload = { ...product };
    if (!form.elements.namedItem("id").value) payload.createdAt = serverTimestamp();
    await setDoc(doc(db, "products", id), payload, { merge: true });
    closeProductDialog();
    await loadProducts();
    notify(product.active ? "Laptop saved and published to the public shop." : "Laptop saved as a hidden listing.");
  } catch (error) {
    setFormFeedback("Save failed: " + error.message, true);
  } finally {
    isSavingProduct = false;
    $("#productSaveBtn").disabled = false;
    $("#productQuickSave").disabled = false;
  }
});

async function loadSiteSettings() {
  try {
    const snapshot = await getDoc(doc(db, "siteSettings", "public"));
    siteSettings = { ...DEFAULT_SETTINGS, ...(snapshot.exists() ? snapshot.data() : {}) };
    populateSettingsForm();
  } catch (error) {
    console.error("Site settings load error:", error);
    $("#settingsStatus").textContent = "Could not load website settings: " + error.message;
  }
}

function populateSettingsForm() {
  const form = $("#siteSettingsForm");
  for (const [key, value] of Object.entries(siteSettings)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = value ?? "";
  }
  $("#settingsStatus").textContent = "Your current business profile is loaded. Save changes to update the public website.";
}

function validOptionalUrl(value, label) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error();
    return url.href;
  } catch {
    throw new Error(label + " must be a valid HTTPS URL.");
  }
}

$("#siteSettingsForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const next = { ...DEFAULT_SETTINGS };

  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    next[key] = String(data.get(key) || "").trim();
  }

  try {
    for (const key of ["mapsUrl", "mapsEmbedUrl", "instagramUrl", "facebookUrl", "youtubeUrl", "linkedinUrl"]) {
      next[key] = validOptionalUrl(next[key], key);
    }
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) {
      throw new Error("Enter a valid business email address.");
    }
    if (next.whatsapp && next.whatsapp.replace(/\D/g, "").length < 10) {
      throw new Error("Enter a WhatsApp number with country code, for example 91 followed by the 10-digit mobile number.");
    }
    next.updatedAt = serverTimestamp();
    $("#settingsStatus").textContent = "Saving website details…";
    await setDoc(doc(db, "siteSettings", "public"), next, { merge: true });
    siteSettings = { ...next };
    $("#settingsStatus").textContent = "Saved. Contact and social details are now available to the public website.";
    notify("Business profile saved. Open or refresh the website to see the changes.");
  } catch (error) {
    $("#settingsStatus").textContent = error.message;
  }
});

setView("overview");
