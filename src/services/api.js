import { formatTime } from "../data/songs";

const TOKEN_STORAGE_KEY = "spotify_react_jwt_token";
const YT_KEY_STORAGE = "spotify_clone_yt_api_key";

export function getStoredToken() {
  try { return localStorage.getItem(TOKEN_STORAGE_KEY) || ""; } catch (_) { return ""; }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch (_) {}
}

export function getYtApiKey() {
  try { return (localStorage.getItem(YT_KEY_STORAGE) || "").trim(); } catch (_) { return ""; }
}

export function setYtApiKey(val) {
  try {
    if (val) localStorage.setItem(YT_KEY_STORAGE, val.trim());
    else localStorage.removeItem(YT_KEY_STORAGE);
  } catch (_) {}
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, { ...options, headers });
  } catch (_) {
    throw new Error("Server connect nahi ho raha — npm start chalakar page refresh karein!");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export async function fetchBackendYoutubeSongs(query, limit = 25) {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=${limit}`, {
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) return { items: [], nextpage: "" };
  const data = await res.json();
  return { items: Array.isArray(data.items) ? data.items : [], nextpage: "" };
}

export async function fetchSaavnSongs(query, limit = 25) {
  const res = await fetch(`https://saavn.dev/api/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`, {
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  const list = (data && data.data && Array.isArray(data.data.results)) ? data.data.results : [];
  return list
    .map(item => {
      const downloads = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
      const bestAudio = downloads[downloads.length - 1] || downloads[0];
      const images = Array.isArray(item.image) ? item.image : [];
      const bestImg = images[images.length - 1] || images[0];
      const artists = (item.artists && Array.isArray(item.artists.primary))
        ? item.artists.primary.map(a => a.name).join(", ")
        : (item.primaryArtists || "Hindi Artist");
      return {
        id: item.id,
        title: (item.name || "Hindi Song").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, "&"),
        artist: artists,
        album: (item.album && item.album.name) || "Full Hindi Song",
        duration: Number(item.duration) || 180,
        cover: bestImg ? bestImg.url : "",
        src: bestAudio ? bestAudio.url : ""
      };
    })
    .filter(s => s.src);
}

export async function fetchPipedAudioStream(videoId) {
  if (!videoId) return null;
  const res = await fetch(`https://api.piped.private.coffee/streams/${encodeURIComponent(videoId)}`, {
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  const streams = Array.isArray(data.audioStreams) ? data.audioStreams : [];
  const preferred = streams.find(s => s.url && (s.mimeType || "").includes("mp4")) || streams.find(s => s.url);
  return preferred ? preferred.url : null;
}

export async function fetchPipedSongs(query, limit = 25, nextpage = "") {
  const url = nextpage
    ? `https://api.piped.private.coffee/nextpage/search?nextpage=${encodeURIComponent(nextpage)}&q=${encodeURIComponent(query)}&filter=videos`
    : `https://api.piped.private.coffee/search?q=${encodeURIComponent(query)}&filter=videos`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("Piped search error " + res.status);
  const data = await res.json();
  const items = (data.items || [])
    .filter(item => item.url && item.url.includes("/watch?v=") && item.duration >= 60 && item.duration <= 1800)
    .slice(0, limit)
    .map(item => ({
      videoId: item.url.split("v=")[1].slice(0, 11),
      title: item.title || "Hindi Song",
      artist: item.uploaderName || "YouTube Music",
      duration: formatTime(item.duration)
    }));
  return { items, nextpage: data.nextpage || null };
}

export async function fetchYoutubeApiSongs(query, limit = 25, pageToken = "") {
  const key = getYtApiKey();
  if (!key) return { items: [], nextPageToken: null };
  let url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&videoCategoryId=10&maxResults=${limit}&q=${encodeURIComponent(query)}&key=${encodeURIComponent(key)}`;
  if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("YouTube API error " + res.status);
  const data = await res.json();
  return {
    items: (data.items || []).filter(item => item.id && item.id.videoId),
    nextPageToken: data.nextPageToken || null
  };
}

export function fetchItunesSongs(term, limit = 25) {
  return new Promise((resolve, reject) => {
    const cbName = "itunesCb_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("iTunes timeout")); }, 8000);

    function cleanup() {
      clearTimeout(timer);
      delete window[cbName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[cbName] = (data) => {
      cleanup();
      resolve((data && data.results ? data.results : []).filter(t => t.previewUrl));
    };

    script.onerror = () => { cleanup(); reject(new Error("iTunes failed")); };
    script.src = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=IN&limit=${limit}&callback=${cbName}`;
    document.body.appendChild(script);
  });
}
