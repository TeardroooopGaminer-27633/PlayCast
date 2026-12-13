import PocketBase from "https://cdn.jsdelivr.net/npm/pocketbase@0.29.0/dist/pocketbase.es.mjs";
const PlayCast = "playcast-1";

// =========================================================
// 1. CONFIGURE POCKETBASE & DISQUS
// =========================================================
const POCKETBASE_URL = "http://127.0.0.1:8090";

// Replace with your Disqus shortname (from disqus.com -> Create a site)
const DISQUS_SHORTNAME = "";

// =========================================================
// 2. APP STATE (Zero localStorage, zero seed videos)
// =========================================================
let pb = null;
let isBackendReady = false;
let publicVideos = [];

let activeFilter = "all";
let activeChannel = null;
let searchQuery = "";
let sortBy = "newest";
let activeVideoId = null;
let subscribedChannels = new Set();

const SWF_PLACEHOLDER_THUMB =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
      <rect width="320" height="180" fill="#1b1012"/>
      <rect x="115" y="45" width="90" height="90" rx="14" fill="#cc181e"/>
      <text x="160" y="103" font-family="Arial,sans-serif" font-size="38" font-weight="bold" fill="#ffffff" text-anchor="middle">SWF</text>
      <text x="160" y="158" font-family="Arial,sans-serif" font-size="12" fill="#cccccc" text-anchor="middle">Flash Player (Ruffle)</text>
    </svg>`
  );

// =========================================================
// 3. HELPERS
// =========================================================
function extractYouTubeId(url) {
  if (!url) return null;
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

function isSwfMedia(video) {
  const fileCheck = (video.mediaFile || "").toLowerCase().endsWith(".swf");
  const urlCheck = (video.videoUrl || "").split("?")[0].toLowerCase().endsWith(".swf");
  return fileCheck || urlCheck;
}

function getPlayableSource(video) {
  if (video.mediaFile && isBackendReady && pb) {
    return pb.files.getURL(video, video.mediaFile);
  }
  return video.videoUrl || "";
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString("en-US");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getFilteredVideos() {
  let list = [...publicVideos];

  if (activeChannel) {
    list = list.filter(
      (v) => v.author.toLowerCase() === activeChannel.toLowerCase()
    );
  } else if (activeFilter === "flash-swf") {
    list = list.filter((v) => v.category === "flash-swf" || isSwfMedia(v));
  } else if (activeFilter !== "all" && activeFilter !== "trending") {
    list = list.filter((v) => v.category === activeFilter);
  }

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.author.toLowerCase().includes(q) ||
        (v.description && v.description.toLowerCase().includes(q))
    );
  }

  if (sortBy === "views" || activeFilter === "trending") {
    list.sort((a, b) => (b.views || 0) - (a.views || 0));
  } else if (sortBy === "likes") {
    list.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  }

  return list;
}

// =========================================================
// 4. POCKETBASE INITIALIZATION & REALTIME SYNC
// =========================================================
async function initBackend() {
  const statusEl = document.getElementById("connectionStatus");
  const bannerEl = document.getElementById("setupBanner");

  try {
    pb = new PocketBase(POCKETBASE_URL);
    pb.autoCancellation(false);

    await loadPublicVideos();
    isBackendReady = true;
    bannerEl.classList.add("hidden");
    statusEl.textContent = "● PocketBase Live";
    statusEl.style.color = "#4ade80";

    pb.collection("videos").subscribe("*", () => {
      loadPublicVideos();
    });
  } catch (err) {
    console.error("PocketBase connection failed:", err);
    statusEl.textContent = "PocketBase Offline";
    statusEl.style.color = "#f87171";
    bannerEl.innerHTML =
      '<strong>PocketBase Offline:</strong> Make sure <code>pocketbase.exe serve</code> is running at <code>http://127.0.0.1:8090</code> and your <code>videos</code> collection has public API rules.';
    bannerEl.classList.remove("hidden");
    renderHome();
  }
}

async function loadPublicVideos() {
  const records = await pb.collection("videos").getFullList({
    sort: "-created"
  });

  publicVideos = records.map((r) => ({
    ...r,
    isPublicDoc: true
  }));

  if (activeVideoId) {
    renderWatch(activeVideoId, false);
  } else {
    renderHome();
  }
}

// =========================================================
// 5. DISQUS EMBED LOADER
// =========================================================
function loadDisqus(video) {
  const threadEl = document.getElementById("disqus_thread");
  if (!threadEl) return;

  if (!DISQUS_SHORTNAME) {
    threadEl.innerHTML =
      '<p style="color:#9e9e9e; font-size:12px;">Set <code>DISQUS_SHORTNAME</code> in <code>app.js</code> to enable Disqus comments on PlayCast.</p>';
    return;
  }

  const pageUrl = `${window.location.origin}${window.location.pathname}?v=${encodeURIComponent(video.id)}`;
  const pageIdentifier = `playcast-video-${video.id}`;
  const pageTitle = video.title;

  if (window.DISQUS) {
    window.DISQUS.reset({
      reload: true,
      config: function () {
        this.page.identifier = pageIdentifier;
        this.page.url = pageUrl;
        this.page.title = pageTitle;
      }
    });
    return;
  }

  window.disqus_config = function () {
    this.page.url = pageUrl;
    this.page.identifier = pageIdentifier;
    this.page.title = pageTitle;
  };

  const d = document;
  const s = d.createElement("script");
  s.src = `https://${encodeURIComponent(DISQUS_SHORTNAME)}.disqus.com/embed.js`;
  s.setAttribute("data-timestamp", String(+new Date()));
  (d.head || d.body).appendChild(s);
}

// =========================================================
// 6. RENDERING: HOME GRID
// =========================================================
function renderHome() {
  activeVideoId = null;

  document.getElementById("homeView").classList.remove("hidden");
  document.getElementById("watchView").classList.add("hidden");

  const grid = document.getElementById("videoGrid");
  const titleEl = document.getElementById("feedTitle");

  if (activeChannel) {
    titleEl.textContent = `Creator: ${activeChannel}`;
  } else if (searchQuery.trim()) {
    titleEl.textContent = `Search results for "${searchQuery}"`;
  } else if (activeFilter === "flash-swf") {
    titleEl.textContent = "Flash & SWF Uploads";
  } else {
    titleEl.textContent = "Recommended & Public Uploads";
  }

  const videos = getFilteredVideos();
  grid.innerHTML = "";

  if (videos.length === 0) {
    grid.innerHTML = `<p style="color:#9e9e9e;">No posts yet. Click <strong>Upload</strong> in the top right to publish a video or <code>.swf</code> file!</p>`;
    return;
  }

  videos.forEach((video) => {
    const swf = isSwfMedia(video);
    const thumb =
      video.thumbnailUrl ||
      (swf ? SWF_PLACEHOLDER_THUMB : "https://via.placeholder.com/320x180/111111/ffffff?text=PlayCast");
    const badge = swf ? "SWF" : video.duration || "4:20";

    const card = document.createElement("div");
    card.className = "video-card";
    card.innerHTML = `
      <div class="thumb-wrap">
        <img src="${thumb}" alt="" />
        <span class="duration-badge" style="${swf ? "background:#cc181e;" : ""}">${badge}</span>
      </div>
      <div class="card-title">${escapeHtml(video.title)}</div>
      <div class="card-meta">
        <div>${escapeHtml(video.author)}</div>
        <div>${formatNumber(video.views)} views • ${video.publishedText || "Just now"}</div>
      </div>
    `;
    card.addEventListener("click", () => openVideo(video.id));
    grid.appendChild(card);
  });
}

// =========================================================
// 7. RENDERING: WATCH PAGE (VIDEO + RUFFLE SWF)
// =========================================================
async function openVideo(videoId) {
  activeVideoId = videoId;
  const video = publicVideos.find((v) => v.id === videoId);
  if (!video) return;

  if (isBackendReady && video.isPublicDoc) {
    pb.collection("videos")
      .update(video.id, { "views+": 1 })
      .catch(() => {});
  } else {
    video.views = (video.views || 0) + 1;
  }

  document.getElementById("homeView").classList.add("hidden");
  document.getElementById("watchView").classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });

  renderWatch(videoId, true);
  loadDisqus(video);
}

function mountRufflePlayer(container, swfUrl) {
  container.innerHTML = "";
  const ruffle = window.RufflePlayer?.newest();
  if (!ruffle) {
    container.innerHTML = `<p style="color:#fff; padding:20px;">Ruffle failed to load. Check your internet connection for the Ruffle CDN.</p>`;
    return;
  }

  const player = ruffle.createPlayer();
  player.style.width = "100%";
  player.style.height = "100%";
  container.appendChild(player);

  player.load({
    url: swfUrl,
    autoplay: "on",
    unmuteOverlay: "visible",
    backgroundColor: "#000000"
  });
}

function renderWatch(videoId, reloadPlayer = true) {
  const video = publicVideos.find((v) => v.id === videoId);
  if (!video) return;

  const swf = isSwfMedia(video);
  const sourceUrl = getPlayableSource(video);

  if (reloadPlayer) {
    const playerBox = document.getElementById("playerContainer");

    if (swf) {
      mountRufflePlayer(playerBox, sourceUrl);
    } else {
      const ytId = extractYouTubeId(sourceUrl);
      if (ytId) {
        playerBox.innerHTML = `
          <iframe
            src="https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
          ></iframe>`;
      } else {
        playerBox.innerHTML = `
          <video src="${escapeHtml(sourceUrl)}" controls autoplay></video>`;
      }
    }
  }

  document.getElementById("watchTitle").textContent = video.title;
  document.getElementById("watchAuthor").textContent = video.author;
  document.getElementById("watchAvatar").textContent = (video.author || "P")[0].toUpperCase();
  document.getElementById("subCountBox").textContent = video.subs || "1,024";
  document.getElementById("watchViews").textContent = `${formatNumber(video.views)} views`;
  document.getElementById("formatBadge").textContent = swf ? "⚡ Flash SWF (Ruffle)" : "";

  const likes = video.likes || 0;
  const dislikes = video.dislikes || 0;
  const total = likes + dislikes;
  const pct = total > 0 ? Math.round((likes / total) * 100) : 95;
  document.getElementById("sparkbarFill").style.width = `${pct}%`;

  document.getElementById("likeCount").textContent = formatNumber(likes);
  document.getElementById("dislikeCount").textContent = formatNumber(dislikes);

  document.getElementById("watchPublished").textContent =
    video.publishedText || "Published on PlayCast";
  document.getElementById("watchDescription").textContent =
    video.description || "No description provided.";
  document.getElementById("watchCategory").textContent = video.category || "Entertainment";

  const subBtn = document.getElementById("subscribeBtn");
  if (subscribedChannels.has(video.author)) {
    subBtn.classList.add("subscribed");
    subBtn.innerHTML = "✓ Subscribed";
  } else {
    subBtn.classList.remove("subscribed");
    subBtn.innerHTML = `<span class="play-tri">▶</span> Subscribe`;
  }

  renderSuggestions(videoId);
}

function renderSuggestions(currentId) {
  const container = document.getElementById("suggestionsList");
  const others = publicVideos.filter((v) => v.id !== currentId);
  container.innerHTML = "";

  if (others.length === 0) {
    container.innerHTML = `<p style="color:#767676; font-size:11px;">No other uploads yet.</p>`;
    return;
  }

  others.forEach((v) => {
    const swf = isSwfMedia(v);
    const thumb =
      v.thumbnailUrl ||
      (swf ? SWF_PLACEHOLDER_THUMB : "https://via.placeholder.com/160x90/111111/ffffff?text=PlayCast");
    const badge = swf ? "SWF" : v.duration || "3:15";

    const item = document.createElement("div");
    item.className = "suggestion-item";
    item.innerHTML = `
      <div class="suggestion-thumb">
        <img src="${thumb}" alt="" />
        <span class="duration-badge" style="${swf ? "background:#cc181e;" : ""}">${badge}</span>
      </div>
      <div class="suggestion-info">
        <div class="suggestion-title">${escapeHtml(v.title)}</div>
        <div class="suggestion-meta">${escapeHtml(v.author)}</div>
        <div class="suggestion-meta">${formatNumber(v.views)} views</div>
      </div>
    `;
    item.addEventListener("click", () => openVideo(v.id));
    container.appendChild(item);
  });
}

// =========================================================
// 8. EVENT LISTENERS
// =========================================================
document.addEventListener("DOMContentLoaded", () => {
  initBackend();

  document.getElementById("logoHome").addEventListener("click", (e) => {
    e.preventDefault();
    activeFilter = "all";
    activeChannel = null;
    searchQuery = "";
    document.getElementById("searchInput").value = "";
    renderHome();
  });

  document.getElementById("guideToggleBtn").addEventListener("click", () => {
    document.getElementById("leftGuide").classList.toggle("collapsed");
  });

  document.querySelectorAll(".guide-item[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".guide-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeChannel = null;
      activeFilter = btn.dataset.filter;
      renderHome();
    });
  });

  document.querySelectorAll(".sub-channel").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".guide-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeChannel = btn.dataset.channel;
      renderHome();
    });
  });

  document.getElementById("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    searchQuery = document.getElementById("searchInput").value;
    renderHome();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    sortBy = e.target.value;
    renderHome();
  });

  document.getElementById("showMoreBtn").addEventListener("click", () => {
    const desc = document.getElementById("watchDescription");
    const btn = document.getElementById("showMoreBtn");
    const collapsed = desc.classList.toggle("collapsed");
    btn.textContent = collapsed ? "SHOW MORE" : "SHOW LESS";
  });

  document.getElementById("subscribeBtn").addEventListener("click", () => {
    const video = publicVideos.find((v) => v.id === activeVideoId);
    if (!video) return;
    if (subscribedChannels.has(video.author)) {
      subscribedChannels.delete(video.author);
    } else {
      subscribedChannels.add(video.author);
    }
    renderWatch(activeVideoId, false);
  });

  document.getElementById("likeBtn").addEventListener("click", () => {
    const video = publicVideos.find((v) => v.id === activeVideoId);
    if (!video) return;
    if (isBackendReady && video.isPublicDoc) {
      pb.collection("videos").update(video.id, { "likes+": 1 });
    } else {
      video.likes = (video.likes || 0) + 1;
      renderWatch(activeVideoId, false);
    }
  });

  document.getElementById("dislikeBtn").addEventListener("click", () => {
    const video = publicVideos.find((v) => v.id === activeVideoId);
    if (!video) return;
    if (isBackendReady && video.isPublicDoc) {
      pb.collection("videos").update(video.id, { "dislikes+": 1 });
    } else {
      video.dislikes = (video.dislikes || 0) + 1;
      renderWatch(activeVideoId, false);
    }
  });

  const modal = document.getElementById("uploadModal");
  document.getElementById("openUploadBtn").addEventListener("click", () => {
    modal.classList.remove("hidden");
  });
  document.getElementById("closeUploadBtn").addEventListener("click", () => {
    modal.classList.add("hidden");
  });
  document.getElementById("cancelUploadBtn").addEventListener("click", () => {
    modal.classList.add("hidden");
  });

  // Publish Video or .SWF File to PocketBase
  document.getElementById("uploadForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const submitBtn = document.getElementById("publishSubmitBtn");
    const title = document.getElementById("upTitle").value.trim();
    const author = document.getElementById("upAuthor").value.trim();
    const category = document.getElementById("upCategory").value;
    const videoUrl = document.getElementById("upVideoUrl").value.trim();
    let thumbnailUrl = document.getElementById("upThumbUrl").value.trim();
    const description = document.getElementById("upDesc").value.trim();
    const fileInput = document.getElementById("upMediaFile");
    const selectedFile = fileInput.files[0];

    if (!selectedFile && !videoUrl) {
      alert("Please either choose a .swf/.mp4/.webm file OR enter a URL.");
      return;
    }

    if (!thumbnailUrl && videoUrl) {
      const ytId = extractYouTubeId(videoUrl);
      if (ytId) {
        thumbnailUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
      }
    }

    const publishedText =
      "Published on " +
      new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      });

    if (isBackendReady) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Uploading...";

      try {
        const formData = new FormData();
        formData.append("title", title);
        formData.append("author", author);
        formData.append("subs", "1,024");
        formData.append("category", category);
        formData.append("duration", selectedFile?.name.toLowerCase().endsWith(".swf") ? "SWF" : "5:00");
        formData.append("views", "1");
        formData.append("likes", "1");
        formData.append("dislikes", "0");
        formData.append("publishedText", publishedText);
        formData.append("videoUrl", videoUrl);
        formData.append("thumbnailUrl", thumbnailUrl);
        formData.append("description", description);

        if (selectedFile) {
          formData.append("mediaFile", selectedFile);
        }

        await pb.collection("videos").create(formData);
      } catch (err) {
        console.error("Upload failed:", err);
        alert("Upload failed—check that `mediaFile` exists in PocketBase and file size is within limits.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Publish to PlayCast";
      }
    } else {
      const objectUrl = selectedFile ? URL.createObjectURL(selectedFile) : videoUrl;
      publicVideos.unshift({
        id: "session-" + Date.now(),
        title,
        author,
        subs: "1,024",
        category,
        duration: selectedFile?.name.toLowerCase().endsWith(".swf") ? "SWF" : "5:00",
        views: 1,
        likes: 1,
        dislikes: 0,
        publishedText,
        videoUrl: objectUrl,
        mediaFile: selectedFile ? selectedFile.name : "",
        thumbnailUrl,
        description
      });
      renderHome();
    }

    e.target.reset();
    modal.classList.add("hidden");
  });
});
