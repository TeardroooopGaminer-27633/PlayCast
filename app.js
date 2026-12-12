import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  increment,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// =========================================================
// 1. PASTE YOUR FIREBASE CONFIG HERE FOR PUBLIC SYNC
// =========================================================
const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

const APP_ID = "ourtube-2013-public";

// =========================================================
// 2. CLASSIC BFDI / 2013 SEED VIDEOS (Shown immediately)
// =========================================================
const SEED_VIDEOS = [
  {
    id: "seed-bfdia-5c",
    title: "BFDIA 5c: No More Snow!",
    author: "jacknjellify",
    subs: "3,657,165",
    category: "object-shows",
    duration: "6:14",
    views: 15672007,
    likes: 79400,
    dislikes: 1120,
    publishedText: "Published on Apr 14, 2013",
    videoUrl: "https://www.youtube.com/watch?v=YrsRLT3u0Cg",
    thumbnailUrl: "https://i.ytimg.com/vi/YrsRLT3u0Cg/hqdefault.jpg",
    description:
      "There used to be snow, but now there isn't.\n\nMusic by Kevin MacLeod (http://incompetech.com), licensed under Creative Commons: By Attribution 3.0"
  },
  {
    id: "seed-messing-bfdi-2",
    title: "Messing with BFDI 2",
    author: "katyj98",
    subs: "131K",
    category: "gaming",
    duration: "5:42",
    views: 2911548,
    likes: 18400,
    dislikes: 340,
    publishedText: "Published on May 14, 2016",
    videoUrl: "https://www.youtube.com/watch?v=7Au7BMvDI0M",
    thumbnailUrl: "https://i.ytimg.com/vi/7Au7BMvDI0M/hqdefault.jpg",
    description:
      "All scenes are done in Algodoo v2.1 - http://www.algodoo.com\nTesting out custom BFDI physics contraptions!"
  },
  {
    id: "seed-bfdia-5d",
    title: "BFDIA 5d: It's a Monster",
    author: "jacknjellify",
    subs: "3,657,165",
    category: "object-shows",
    duration: "10:37",
    views: 18420910,
    likes: 94200,
    dislikes: 1450,
    publishedText: "Published on Jun 12, 2013",
    videoUrl: "https://www.youtube.com/watch?v=4q77333e0I8",
    thumbnailUrl: "https://i.ytimg.com/vi/4q77333e0I8/hqdefault.jpg",
    description:
      "Welcome to the Evil Forest! Who will reach Yoyle Mountain first?"
  },
  {
    id: "seed-carykh-timetravel",
    title: "Cary teaches you how to time travel",
    author: "carykh",
    subs: "842K",
    category: "animation",
    duration: "2:45",
    views: 5510320,
    likes: 142000,
    dislikes: 980,
    publishedText: "Published on Aug 22, 2013",
    videoUrl: "https://www.youtube.com/watch?v=pS_5h-n73L8",
    thumbnailUrl: "https://i.ytimg.com/vi/pS_5h-n73L8/hqdefault.jpg",
    description:
      "First rule of time travel: don't break the timeline."
  }
];

// =========================================================
// 3. APP STATE (Zero localStorage)
// =========================================================
let db = null;
let isFirebaseReady = false;
let publicVideos = [];
let currentComments = [];
let unsubscribeComments = null;

let activeFilter = "all";
let activeChannel = null;
let searchQuery = "";
let sortBy = "newest";
let activeVideoId = null;
let subscribedChannels = new Set();

// =========================================================
// 4. HELPERS
// =========================================================
function extractYouTubeId(url) {
  if (!url) return null;
  const regExp =
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
  const match = url.match(regExp);
  return match ? match[1] : null;
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString("en-US");
}

function getAllVideos() {
  return [...publicVideos, ...SEED_VIDEOS];
}

function getFilteredVideos() {
  let list = getAllVideos();

  if (activeChannel) {
    list = list.filter(
      (v) => v.author.toLowerCase() === activeChannel.toLowerCase()
    );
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
// 5. FIREBASE INITIALIZATION
// =========================================================
function initBackend() {
  const statusEl = document.getElementById("connectionStatus");
  const bannerEl = document.getElementById("setupBanner");

  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    statusEl.textContent = "Preview Mode (Add Firebase Keys)";
    bannerEl.classList.remove("hidden");
    renderHome();
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    db = getFirestore(app);

    signInAnonymously(auth).catch((err) => {
      console.error("Auth error:", err);
    });

    onAuthStateChanged(auth, (user) => {
      if (user) {
        isFirebaseReady = true;
        statusEl.textContent = "● Public Live";
        statusEl.style.color = "#4ade80";
        subscribeToPublicVideos();
      }
    });
  } catch (err) {
    console.error("Firebase init failed:", err);
    statusEl.textContent = "Offline";
  }
}

function subscribeToPublicVideos() {
  const videosRef = collection(db, "artifacts", APP_ID, "public", "data", "videos");
  const q = query(videosRef, orderBy("createdAt", "desc"));

  onSnapshot(q, (snapshot) => {
    publicVideos = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      isPublicDoc: true,
      ...docSnap.data()
    }));

    if (activeVideoId) {
      renderWatch(activeVideoId, false);
    } else {
      renderHome();
    }
  });
}

// =========================================================
// 6. RENDERING: HOME GRID
// =========================================================
function renderHome() {
  activeVideoId = null;
  if (unsubscribeComments) {
    unsubscribeComments();
    unsubscribeComments = null;
  }

  document.getElementById("homeView").classList.remove("hidden");
  document.getElementById("watchView").classList.add("hidden");

  const grid = document.getElementById("videoGrid");
  const titleEl = document.getElementById("feedTitle");

  if (activeChannel) {
    titleEl.textContent = `Channel: ${activeChannel}`;
  } else if (searchQuery.trim()) {
    titleEl.textContent = `Search results for "${searchQuery}"`;
  } else {
    titleEl.textContent = "Recommended & Public Uploads";
  }

  const videos = getFilteredVideos();
  grid.innerHTML = "";

  if (videos.length === 0) {
    grid.innerHTML = `<p style="color:#9e9e9e;">No videos found. Click Upload to post one publicly!</p>`;
    return;
  }

  videos.forEach((video) => {
    const card = document.createElement("div");
    card.className = "video-card";
    card.innerHTML = `
      <div class="thumb-wrap">
        <img src="${video.thumbnailUrl || "https://via.placeholder.com/320x180/111111/ffffff?text=OurTube"}" alt="" />
        <span class="duration-badge">${video.duration || "4:20"}</span>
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
// 7. RENDERING: 2013 WATCH PAGE
// =========================================================
async function openVideo(videoId) {
  activeVideoId = videoId;
  const video = getAllVideos().find((v) => v.id === videoId);
  if (!video) return;

  // Increment public view counter in Firestore
  if (isFirebaseReady && video.isPublicDoc) {
    const vidRef = doc(db, "artifacts", APP_ID, "public", "data", "videos", video.id);
    updateDoc(vidRef, { views: increment(1) }).catch(() => {});
  } else {
    video.views = (video.views || 0) + 1;
  }

  document.getElementById("homeView").classList.add("hidden");
  document.getElementById("watchView").classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });

  renderWatch(videoId, true);
  listenToComments(videoId);
}

function renderWatch(videoId, reloadPlayer = true) {
  const video = getAllVideos().find((v) => v.id === videoId);
  if (!video) return;

  if (reloadPlayer) {
    const playerBox = document.getElementById("playerContainer");
    const ytId = extractYouTubeId(video.videoUrl);

    if (ytId) {
      playerBox.innerHTML = `
        <iframe
          src="https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen
        ></iframe>`;
    } else {
      playerBox.innerHTML = `
        <video src="${escapeHtml(video.videoUrl)}" controls autoplay></video>`;
    }
  }

  document.getElementById("watchTitle").textContent = video.title;
  document.getElementById("watchAuthor").textContent = video.author;
  document.getElementById("watchAvatar").textContent = (video.author || "U")[0].toUpperCase();
  document.getElementById("subCountBox").textContent = video.subs || "1,337";
  document.getElementById("watchViews").textContent = `${formatNumber(video.views)} views`;

  const likes = video.likes || 0;
  const dislikes = video.dislikes || 0;
  const total = likes + dislikes;
  const pct = total > 0 ? Math.round((likes / total) * 100) : 95;
  document.getElementById("sparkbarFill").style.width = `${pct}%`;

  document.getElementById("likeCount").textContent = formatNumber(likes);
  document.getElementById("dislikeCount").textContent = formatNumber(dislikes);

  document.getElementById("watchPublished").textContent =
    video.publishedText || "Published on OurTube";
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
  const others = getAllVideos().filter((v) => v.id !== currentId);
  container.innerHTML = "";

  others.forEach((v) => {
    const item = document.createElement("div");
    item.className = "suggestion-item";
    item.innerHTML = `
      <div class="suggestion-thumb">
        <img src="${v.thumbnailUrl || "https://via.placeholder.com/160x90/111111/ffffff?text=OurTube"}" alt="" />
        <span class="duration-badge">${v.duration || "3:15"}</span>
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
// 8. PUBLIC COMMENTS
// =========================================================
function listenToComments(videoId) {
  if (unsubscribeComments) {
    unsubscribeComments();
    unsubscribeComments = null;
  }

  currentComments = [];
  renderComments();

  if (!isFirebaseReady) return;

  const commentsRef = collection(
    db,
    "artifacts",
    APP_ID,
    "public",
    "data",
    "videos",
    videoId,
    "comments"
  );
  const q = query(commentsRef, orderBy("createdAt", "desc"));

  unsubscribeComments = onSnapshot(q, (snap) => {
    currentComments = snap.docs.map((d) => d.data());
    renderComments();
  });
}

function renderComments() {
  const list = document.getElementById("commentsList");
  document.getElementById("commentCount").textContent = currentComments.length;
  list.innerHTML = "";

  if (currentComments.length === 0) {
    list.innerHTML = `<p style="color:#767676; font-size:12px;">No public comments yet. Be the first to comment!</p>`;
    return;
  }

  currentComments.forEach((c) => {
    const div = document.createElement("div");
    div.className = "comment-item";
    div.innerHTML = `
      <div class="comment-meta">
        <span class="comment-author">${escapeHtml(c.author || "Anonymous")}</span>
        <span class="comment-date">${c.dateText || "Just now"}</span>
      </div>
      <div class="comment-body">${escapeHtml(c.text || "")}</div>
    `;
    list.appendChild(div);
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// =========================================================
// 9. EVENT LISTENERS
// =========================================================
document.addEventListener("DOMContentLoaded", () => {
  initBackend();

  // Logo -> Home
  document.getElementById("logoHome").addEventListener("click", (e) => {
    e.preventDefault();
    activeFilter = "all";
    activeChannel = null;
    searchQuery = "";
    document.getElementById("searchInput").value = "";
    renderHome();
  });

  // Toggle Left Guide
  document.getElementById("guideToggleBtn").addEventListener("click", () => {
    document.getElementById("leftGuide").classList.toggle("collapsed");
  });

  // Left Guide Categories & Channels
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

  // Search & Sort
  document.getElementById("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    searchQuery = document.getElementById("searchInput").value;
    renderHome();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    sortBy = e.target.value;
    renderHome();
  });

  // Watch Page Controls
  document.getElementById("showMoreBtn").addEventListener("click", () => {
    const desc = document.getElementById("watchDescription");
    const btn = document.getElementById("showMoreBtn");
    const collapsed = desc.classList.toggle("collapsed");
    btn.textContent = collapsed ? "SHOW MORE" : "SHOW LESS";
  });

  document.getElementById("subscribeBtn").addEventListener("click", () => {
    const video = getAllVideos().find((v) => v.id === activeVideoId);
    if (!video) return;
    if (subscribedChannels.has(video.author)) {
      subscribedChannels.delete(video.author);
    } else {
      subscribedChannels.add(video.author);
    }
    renderWatch(activeVideoId, false);
  });

  document.getElementById("likeBtn").addEventListener("click", () => {
    const video = getAllVideos().find((v) => v.id === activeVideoId);
    if (!video) return;
    if (isFirebaseReady && video.isPublicDoc) {
      updateDoc(doc(db, "artifacts", APP_ID, "public", "data", "videos", video.id), {
        likes: increment(1)
      });
    } else {
      video.likes = (video.likes || 0) + 1;
      renderWatch(activeVideoId, false);
    }
  });

  document.getElementById("dislikeBtn").addEventListener("click", () => {
    const video = getAllVideos().find((v) => v.id === activeVideoId);
    if (!video) return;
    if (isFirebaseReady && video.isPublicDoc) {
      updateDoc(doc(db, "artifacts", APP_ID, "public", "data", "videos", video.id), {
        dislikes: increment(1)
      });
    } else {
      video.dislikes = (video.dislikes || 0) + 1;
      renderWatch(activeVideoId, false);
    }
  });

  // Post Public Comment
  document.getElementById("commentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeVideoId) return;

    const author = document.getElementById("commentAuthor").value.trim();
    const text = document.getElementById("commentText").value.trim();
    if (!author || !text) return;

    const dateText = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });

    if (isFirebaseReady) {
      const commentsRef = collection(
        db,
        "artifacts",
        APP_ID,
        "public",
        "data",
        "videos",
        activeVideoId,
        "comments"
      );
      await addDoc(commentsRef, {
        author,
        text,
        dateText,
        createdAt: serverTimestamp()
      });
    } else {
      currentComments.unshift({ author, text, dateText });
      renderComments();
    }

    document.getElementById("commentText").value = "";
  });

  // Upload Modal Controls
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

  // Publish Video Publicly
  document.getElementById("uploadForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const title = document.getElementById("upTitle").value.trim();
    const author = document.getElementById("upAuthor").value.trim();
    const category = document.getElementById("upCategory").value;
    const videoUrl = document.getElementById("upVideoUrl").value.trim();
    let thumbnailUrl = document.getElementById("upThumbUrl").value.trim();
    const description = document.getElementById("upDesc").value.trim();

    if (!thumbnailUrl) {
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

    const newVideo = {
      title,
      author,
      subs: "1,024",
      category,
      duration: "5:00",
      views: 1,
      likes: 1,
      dislikes: 0,
      publishedText,
      videoUrl,
      thumbnailUrl,
      description
    };

    if (isFirebaseReady) {
      const videosRef = collection(db, "artifacts", APP_ID, "public", "data", "videos");
      await addDoc(videosRef, {
        ...newVideo,
        createdAt: serverTimestamp()
      });
    } else {
      publicVideos.unshift({
        id: "local-session-" + Date.now(),
        ...newVideo
      });
      renderHome();
    }

    e.target.reset();
    modal.classList.add("hidden");
  });
});
