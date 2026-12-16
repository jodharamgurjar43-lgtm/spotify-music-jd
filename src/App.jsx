import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_PLANS,
  INITIAL_HINDI_SONGS,
  SIDEBAR_PLAYLISTS,
  extractYoutubeId,
  formatTime
} from "./data/songs";
import {
  apiRequest,
  fetchBackendYoutubeSongs,
  fetchItunesSongs,
  fetchPipedAudioStream,
  fetchPipedSongs,
  fetchSaavnSongs,
  fetchYoutubeApiSongs,
  getStoredToken,
  getYtApiKey,
  setStoredToken,
  setYtApiKey
} from "./services/api";
import SongTable from "./components/SongTable";
import AdminPage from "./components/AdminPage";
import { AccountModal, AuthModal, PremiumModal, SleepModal, YtKeyModal } from "./components/Modals";

const REEL_GRADIENTS = [
  "linear-gradient(135deg, #1a1033 0%, #0f172a 50%, #092e20 100%)",
  "linear-gradient(135deg, #3b0764 0%, #1e1b4b 50%, #0f172a 100%)",
  "linear-gradient(135deg, #064e3b 0%, #0f172a 50%, #312e81 100%)",
  "linear-gradient(135deg, #4c0519 0%, #1f122b 50%, #0f172a 100%)",
  "linear-gradient(135deg, #0c4a6e 0%, #1e1b4b 50%, #064e3b 100%)"
];

export default function App() {
  if (typeof window !== "undefined" && window.location.pathname === "/admin") {
    return <AdminPage />;
  }

  const [songs, setSongs] = useState(INITIAL_HINDI_SONGS);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [volume, setVolume] = useState(70);
  const [isMuted, setIsMuted] = useState(false);
  const [likedIds, setLikedIds] = useState(() => new Set());
  const [queue, setQueue] = useState([]);
  const [viewHistory, setViewHistory] = useState(["home"]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const activeView = viewHistory[historyIndex];
  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < viewHistory.length - 1;

  function setActiveView(nextView) {
    if (nextView === activeView) return;
    setViewHistory(prev => [...prev.slice(0, historyIndex + 1), nextView]);
    setHistoryIndex(prev => prev + 1);
    try {
      window.history.pushState({ view: nextView }, "");
    } catch (_) {}
  }

  useEffect(() => {
    try {
      window.history.replaceState({ view: "home" }, "");
    } catch (_) {}
    function onPopState() {
      setFullPlayerOpen(open => {
        if (open) return false;
        setHistoryIndex(i => Math.max(0, i - 1));
        return false;
      });
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [progress, setProgress] = useState({ current: 0, duration: 0 });
  const [toasts, setToasts] = useState([]);

  // Auth & Premium state (backed by Express + JWT)
  const [user, setUser] = useState(null);
  const [plans, setPlans] = useState(DEFAULT_PLANS);
  const [upiId, setUpiId] = useState("ankushgurja12-1@okicici");
  const [otpEnabled, setOtpEnabled] = useState(false);
  const [authModal, setAuthModal] = useState({ open: false, tab: "signup" });
  const [accountOpen, setAccountOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [ytModalOpen, setYtModalOpen] = useState(false);
  const [ytApiKeyState, setYtApiKeyState] = useState(getYtApiKey);
  const [timerLeftSec, setTimerLeftSec] = useState(0);
  const [fullPlayerOpen, setFullPlayerOpen] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchMode, setSearchMode] = useState("yt");
  const [searchNextPage, setSearchNextPage] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);

  const audioRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const pendingYtRef = useRef(null);
  const activeEngineRef = useRef("audio");
  const songsRef = useRef(songs);
  const currentIndexRef = useRef(currentIndex);
  const hasStartedRef = useRef(false);
  const nextDynIdRef = useRef(1000);
  const searchTokenRef = useRef(0);
  const searchCacheRef = useRef(new Map());
  const reelTouchYRef = useRef(null);
  const reelWheelLockRef = useRef(0);
  const reelScrollTimerRef = useRef(null);
  const reelFeedRef = useRef(null);
  const isProgrammaticScrollRef = useRef(false);

  useEffect(() => {
    if (!fullPlayerOpen || !reelFeedRef.current) return;
    const container = reelFeedRef.current;
    const cards = container.querySelectorAll("[data-reel-index]");
    const observer = new IntersectionObserver(
      (entries) => {
        if (isProgrammaticScrollRef.current) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.getAttribute("data-reel-index"));
            if (!Number.isNaN(idx) && idx !== currentIndexRef.current) {
              playSong(idx);
            }
          }
        }
      },
      { root: container, threshold: 0.7 }
    );
    cards.forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, [fullPlayerOpen, songs.length]);

  useEffect(() => {
    if (fullPlayerOpen && reelFeedRef.current) {
      isProgrammaticScrollRef.current = true;
      reelFeedRef.current.scrollTo({
        top: currentIndex * reelFeedRef.current.clientHeight,
        behavior: "smooth"
      });
      setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 450);
    }
  }, [fullPlayerOpen, currentIndex]);
  const canvasRef = useRef(null);

  songsRef.current = songs;
  currentIndexRef.current = currentIndex;

  function showToast(msg, type = "success") {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, msg, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3200);
  }

  // Load config & persisted JWT session on mount
  useEffect(() => {
    apiRequest("/api/config")
      .then(cfg => {
        if (cfg.upiId) setUpiId(cfg.upiId);
        if (cfg.plans) setPlans(cfg.plans);
        setOtpEnabled(Boolean(cfg.otpEnabled));
      })
      .catch(() => {});

    if (getStoredToken()) {
      apiRequest("/api/auth/me")
        .then(res => setUser(res.user))
        .catch(() => setStoredToken(""));
    }
  }, []);

  // Theme toggle
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  }, [isDark]);

  // Sleep timer countdown
  useEffect(() => {
    if (timerLeftSec <= 0) return;
    const t = setInterval(() => {
      setTimerLeftSec(prev => {
        if (prev <= 1) {
          stopAllPlayback();
          setIsPlaying(false);
          showToast("💤 Sleep Timer: Music stopped!", "info");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [timerLeftSec]);

  // Simulated bar visualizer
  useEffect(() => {
    let raf;
    function draw() {
      const c = canvasRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        const W = c.width;
        const H = c.height;
        const bars = 20;
        const barW = W / bars - 1;
        ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < bars; i++) {
          const val = (isPlaying ? Math.random() * 180 + 20 : 10) / 255;
          const barH = val * H;
          ctx.fillStyle = isPlaying ? "#1db954" : "#333";
          ctx.fillRect(i * (barW + 1), H - barH, barW, barH);
        }
      }
      raf = requestAnimationFrame(draw);
    }
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  // YouTube IFrame API setup
  useEffect(() => {
    function initYtPlayer() {
      if (ytPlayerRef.current || !window.YT || !window.YT.Player) return;
      ytPlayerRef.current = new window.YT.Player("ytPlayer", {
        height: "135",
        width: "240",
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          rel: 0,
          playsinline: 1,
          origin: window.location.origin
        },
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            if (!isMuted && typeof ytPlayerRef.current.unMute === "function") {
              ytPlayerRef.current.unMute();
            }
            ytPlayerRef.current.setVolume(isMuted ? 0 : volume);
            if (pendingYtRef.current && activeEngineRef.current === "youtube") {
              const vid = pendingYtRef.current;
              pendingYtRef.current = null;
              ytPlayerRef.current.loadVideoById(vid);
            }
          },
          onStateChange: e => {
            if (activeEngineRef.current !== "youtube") return;
            if (e.data === window.YT.PlayerState.CUED && hasStartedRef.current) {
              ytPlayerRef.current.playVideo();
            } else if (e.data === window.YT.PlayerState.PLAYING) {
              setIsPlaying(true);
              const dur = ytPlayerRef.current.getDuration();
              if (dur > 0) setProgress(p => ({ ...p, duration: dur }));
            } else if (e.data === window.YT.PlayerState.ENDED) {
              if (isRepeat) {
                ytPlayerRef.current.seekTo(0, true);
                ytPlayerRef.current.playVideo();
              } else {
                handleNext();
              }
            }
          },
          onError: async () => {
            if (activeEngineRef.current !== "youtube") return;
            const idx = currentIndexRef.current;
            playSong(idx, true);
          }
        }
      });
    }

    if (window.YT && window.YT.Player) {
      initYtPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initYtPlayer;
    }

    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      document.head.appendChild(tag);
    }
  }, []);

  // Poll YouTube progress while playing
  useEffect(() => {
    const id = setInterval(() => {
      if (activeEngineRef.current === "youtube" && ytReadyRef.current && ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === "function") {
        const dur = ytPlayerRef.current.getDuration() || 0;
        const cur = ytPlayerRef.current.getCurrentTime() || 0;
        if (dur > 0) setProgress({ current: cur, duration: dur });
      }
    }, 450);
    return () => clearInterval(id);
  }, []);

  // Escape key closes open modals
  useEffect(() => {
    const onKey = e => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
        setAuthModal(prev => ({ ...prev, open: false }));
        setAccountOpen(false);
        setPremiumOpen(false);
        setSleepOpen(false);
        setYtModalOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function stopAllPlayback() {
    pendingYtRef.current = null;
    if (audioRef.current) audioRef.current.pause();
    if (ytReadyRef.current && ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === "function") {
      try { ytPlayerRef.current.pauseVideo(); } catch (_) {}
    }
  }

  async function playSong(idx, skipYt = false) {
    const list = songsRef.current;
    const song = list[idx];
    if (!song) return;

    setCurrentIndex(idx);
    stopAllPlayback();
    hasStartedRef.current = true;
    setProgress({ current: 0, duration: 0 });

    if (!skipYt && !song._ytBlocked && song.youtubeId) {
      activeEngineRef.current = "youtube";
      setIsPlaying(true);
      if (ytReadyRef.current && ytPlayerRef.current && typeof ytPlayerRef.current.loadVideoById === "function") {
        if (!isMuted && typeof ytPlayerRef.current.unMute === "function") {
          ytPlayerRef.current.unMute();
        }
        if (typeof ytPlayerRef.current.setVolume === "function") {
          ytPlayerRef.current.setVolume(isMuted ? 0 : volume);
        }
        ytPlayerRef.current.loadVideoById(song.youtubeId);
      } else {
        pendingYtRef.current = song.youtubeId;
      }
      return;
    }

    activeEngineRef.current = "audio";
    if (!song._resolved && song.src.includes("soundhelix.com")) {
      song._resolved = true;
      try {
        if (song.youtubeId) {
          const streamUrl = await fetchPipedAudioStream(song.youtubeId);
          if (streamUrl) song.src = streamUrl;
        }
        if (song.src.includes("soundhelix.com")) {
          const cleanTitle = (song.title || "").split(/[|\-–(]/)[0].trim();
          let res = await fetchItunesSongs(cleanTitle || song.title, 5);
          const titleWords = (cleanTitle || song.title).toLowerCase().split(/\s+/).filter(w => w.length >= 3);
          const matched = res.find(r => {
            const tn = (r.trackName || "").toLowerCase();
            return titleWords.some(w => tn.includes(w));
          });
          if (matched && matched.previewUrl) song.src = matched.previewUrl;
        }
      } catch (_) {}
    }
    if (audioRef.current) {
      audioRef.current.src = song.src;
      audioRef.current.play().catch(() => {});
    }
    setIsPlaying(true);
  }

  function togglePlay() {
    if (!hasStartedRef.current) { playSong(currentIndex); return; }
    if (activeEngineRef.current === "youtube" && ytReadyRef.current && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
      } else {
        if (!isMuted && typeof ytPlayerRef.current.unMute === "function") {
          ytPlayerRef.current.unMute();
        }
        if (typeof ytPlayerRef.current.setVolume === "function") {
          ytPlayerRef.current.setVolume(isMuted ? 0 : volume);
        }
        ytPlayerRef.current.playVideo();
      }
      setIsPlaying(!isPlaying);
      return;
    }
    if (audioRef.current) {
      if (isPlaying) audioRef.current.pause();
      else audioRef.current.play().catch(() => {});
    }
    setIsPlaying(!isPlaying);
  }

  function handleNext() {
    if (queue.length > 0) {
      const [nextIdx, ...rest] = queue;
      setQueue(rest);
      playSong(nextIdx);
      return;
    }
    if (isShuffle && songs.length > 1) {
      let r;
      do { r = Math.floor(Math.random() * songs.length); } while (r === currentIndex);
      playSong(r);
      return;
    }
    playSong((currentIndex + 1) % songs.length);
  }

  function handlePrev() {
    if (progress.current > 3) {
      if (activeEngineRef.current === "youtube" && ytReadyRef.current && ytPlayerRef.current) ytPlayerRef.current.seekTo(0, true);
      else if (audioRef.current) audioRef.current.currentTime = 0;
      return;
    }
    playSong((currentIndex - 1 + songs.length) % songs.length);
  }

  function seekToPct(e) {
    const clientX = e.touches?.[0]?.clientX ?? e.changedTouches?.[0]?.clientX ?? e.clientX;
    if (typeof clientX !== "number") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (activeEngineRef.current === "youtube" && ytReadyRef.current && ytPlayerRef.current) {
      const dur = ytPlayerRef.current.getDuration();
      if (dur) {
        ytPlayerRef.current.seekTo(pct * dur, true);
        setProgress({ current: pct * dur, duration: dur });
      }
      return;
    }
    if (audioRef.current && audioRef.current.duration) {
      audioRef.current.currentTime = pct * audioRef.current.duration;
    }
  }

  function updateVolume(val) {
    const num = Number(val);
    setVolume(num);
    setIsMuted(num === 0);
    if (audioRef.current) audioRef.current.volume = num / 100;
    if (ytReadyRef.current && ytPlayerRef.current && typeof ytPlayerRef.current.setVolume === "function") {
      ytPlayerRef.current.setVolume(num);
      if (num === 0) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    }
  }

  function registerDynamicTrack(track) {
    const list = [...songsRef.current];
    const existing = list.findIndex(s => (track.youtubeId && s.youtubeId === track.youtubeId) || (track.trackId && s.trackId === track.trackId));
    if (existing !== -1) return existing;
    list.push({ id: nextDynIdRef.current++, ...track });
    songsRef.current = list;
    setSongs(list);
    return list.length - 1;
  }

  // Live search effect
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const token = ++searchTokenRef.current;
    if (!trimmed) {
      setSearchResults([]);
      setSearchNextPage(null);
      return;
    }

    const pastedYt = extractYoutubeId(trimmed);
    if (pastedYt) {
      const idx = registerDynamicTrack({
        youtubeId: pastedYt,
        title: `YouTube Song (${pastedYt})`,
        artist: "YouTube Full Track",
        album: "Full Hindi Song",
        duration: "Full",
        cover: `https://i.ytimg.com/vi/${pastedYt}/hqdefault.jpg`,
        src: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        lyrics: "Streaming from YouTube Player."
      });
      setSearchMode("yt");
      setSearchResults([{ song: songsRef.current[idx], index: idx }]);
      setSearchNextPage(null);
      return;
    }

    const q = trimmed.toLowerCase();
    const local = songsRef.current
      .map((song, index) => ({ song, index }))
      .filter(({ song }) => song.title.toLowerCase().includes(q) || song.artist.toLowerCase().includes(q) || song.album.toLowerCase().includes(q));
    setSearchResults(local);

    const t = setTimeout(async () => {
      setSearchLoading(true);
      try {
        if (ytApiKeyState) {
          const { items, nextPageToken } = await fetchYoutubeApiSongs(trimmed, 25);
          if (token !== searchTokenRef.current) return;
          const mapped = items.map(it => {
            const vid = it.id.videoId;
            const sn = it.snippet || {};
            const idx = registerDynamicTrack({
              youtubeId: vid,
              title: sn.title || "YouTube Song",
              artist: sn.channelTitle || "YouTube Music",
              album: "Full Hindi Song",
              duration: "Full",
              cover: (sn.thumbnails && sn.thumbnails.high ? sn.thumbnails.high.url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`),
              src: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
              lyrics: `${sn.title || "Song"} — Streaming via YouTube.`
            });
            return { song: songsRef.current[idx], index: idx };
          });
          setSearchMode("yt");
          setSearchNextPage(nextPageToken);
          setSearchResults(mergeUnique([...local, ...mapped]));
        } else {
          let ok = false;
          try {
            const cacheKey = trimmed.toLowerCase();
            let cached = searchCacheRef.current.get(cacheKey);
            let { items, nextpage } = cached || await fetchBackendYoutubeSongs(trimmed, 25);
            if (!items || items.length === 0) {
              const pipedRes = await fetchPipedSongs(trimmed, 25);
              items = pipedRes.items;
              nextpage = pipedRes.nextpage;
            }
            if (!cached && items && items.length > 0) {
              searchCacheRef.current.set(cacheKey, { items, nextpage });
            }
            if (token !== searchTokenRef.current) return;
            if (items && items.length > 0) {
              const isLyrical = (t) => /lyrical|lyrics|audio/i.test(t || "");
              items = [...items].sort((a, b) => Number(isLyrical(b.title)) - Number(isLyrical(a.title)));
            }
            if (items.length > 0) {
              ok = true;
              const mapped = items.map((item) => {
                const idx = registerDynamicTrack({
                  youtubeId: item.videoId,
                  altYoutubeIds: [],
                  title: item.title,
                  artist: item.artist,
                  album: "Full Hindi Song",
                  duration: item.duration,
                  cover: `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
                  src: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
                  lyrics: `${item.title} — ${item.artist}\n\n🎵 Full song streaming via YouTube.`
                });
                return { song: songsRef.current[idx], index: idx };
              });
              setSearchMode("yt");
              setSearchNextPage(nextpage);
              setSearchResults(mergeUnique([...local, ...mapped]));
            }
          } catch (_) {}

          if (!ok) {
            try {
              const saavnTracks = await fetchSaavnSongs(trimmed, 25);
              if (token !== searchTokenRef.current) return;
              if (saavnTracks.length > 0) {
                ok = true;
                const mapped = saavnTracks.map(tr => {
                  const idx = registerDynamicTrack({
                    trackId: tr.id,
                    title: tr.title,
                    artist: tr.artist,
                    album: tr.album,
                    duration: formatTime(tr.duration),
                    cover: tr.cover || "https://picsum.photos/seed/music/300/300",
                    src: tr.src,
                    _resolved: true,
                    lyrics: `${tr.title} — ${tr.artist}\n\n🎵 Full song streaming via JioSaavn.`
                  });
                  return { song: songsRef.current[idx], index: idx };
                });
                setSearchMode("saavn");
                setSearchNextPage("");
                setSearchResults(mergeUnique([...local, ...mapped]));
              }
            } catch (_) {}
          }

          if (!ok) {
            const itTracks = await fetchItunesSongs(trimmed, 25);
            if (token !== searchTokenRef.current) return;
            const mapped = itTracks.map(tr => {
              const idx = registerDynamicTrack({
                trackId: tr.trackId,
                title: tr.trackName,
                artist: tr.artistName,
                album: tr.collectionName || "Single",
                duration: "0:30",
                cover: (tr.artworkUrl100 || "https://picsum.photos/seed/music/300/300").replace("100x100bb", "300x300bb"),
                src: tr.previewUrl,
                _resolved: true,
                lyrics: `${tr.trackName} — ${tr.artistName}\n\n🎵 Playing 30-second preview via iTunes.`
              });
              return { song: songsRef.current[idx], index: idx };
            });
            setSearchMode("itunes");
            setSearchNextPage(null);
            setSearchResults(mergeUnique([...local, ...mapped]));
          }
        }
      } catch (_) {}
      if (token === searchTokenRef.current) setSearchLoading(false);
    }, 400);

    return () => clearTimeout(t);
  }, [searchQuery, ytApiKeyState]);

  function mergeUnique(arr) {
    const seen = new Set();
    return arr.filter(({ song }) => {
      const k = song.youtubeId ? `yt|${song.youtubeId}` : `${song.title}|${song.artist}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  async function loadMoreResults() {
    if (!searchNextPage) return;
    setSearchLoading(true);
    try {
      if (ytApiKeyState) {
        const { items, nextPageToken } = await fetchYoutubeApiSongs(searchQuery.trim(), 25, searchNextPage);
        const mapped = items.map(it => {
          const vid = it.id.videoId;
          const sn = it.snippet || {};
          const idx = registerDynamicTrack({
            youtubeId: vid,
            title: sn.title || "YouTube Song",
            artist: sn.channelTitle || "YouTube Music",
            album: "Full Hindi Song",
            duration: "Full",
            cover: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            src: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
            lyrics: "Streaming via YouTube."
          });
          return { song: songsRef.current[idx], index: idx };
        });
        setSearchNextPage(nextPageToken);
        setSearchResults(prev => mergeUnique([...prev, ...mapped]));
      } else {
        const { items, nextpage } = await fetchPipedSongs(searchQuery.trim(), 25, searchNextPage);
        const mapped = items.map(item => {
          const idx = registerDynamicTrack({
            youtubeId: item.videoId,
            title: item.title,
            artist: item.artist,
            album: "Full Hindi Song",
            duration: item.duration,
            cover: `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
            src: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
            lyrics: "Streaming via YouTube."
          });
          return { song: songsRef.current[idx], index: idx };
        });
        setSearchNextPage(nextpage);
        setSearchResults(prev => mergeUnique([...prev, ...mapped]));
      }
    } catch (_) {
      showToast("Aur songs load nahi ho paaye.", "error");
    } finally {
      setSearchLoading(false);
    }
  }

  // Auth + Subscription Backend handlers
  async function handleSignup(payload) {
    try {
      const res = await apiRequest("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setStoredToken(res.token);
      setUser(res.user);
      setAuthModal({ open: false, tab: "signup" });
      showToast(
        otpEnabled
          ? `🎁 Welcome ${res.user.name}! OTP verified & 1-Day Free Trial (24 hrs) activate ho gaya!`
          : `🎁 Welcome ${res.user.name}! 1-Day Free Trial (24 hrs) activate ho gaya!`,
        "success"
      );
      return true;
    } catch (err) {
      showToast(err.message, "error");
      return false;
    }
  }

  async function handleLogin(payload) {
    try {
      const res = await apiRequest("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
      setStoredToken(res.token);
      setUser(res.user);
      setAuthModal({ open: false, tab: "login" });
      showToast(`👋 Welcome back, ${res.user.name}!`, "success");
      return true;
    } catch (err) {
      showToast(err.message, "error");
      return false;
    }
  }

  async function handleSendOtp(phone, email = "", mode = "signup") {
    try {
      const res = await apiRequest("/api/auth/send-otp", {
        method: "POST",
        body: JSON.stringify({ phone, email, mode })
      });
      showToast(
        res.liveSms
          ? "📲 SMS OTP bhej diya gaya!"
          : res.liveEmail
            ? `📧 ${email} par OTP bhej diya gaya!`
            : `🔐 Verification Code: ${res.demoOtp}`,
        "info"
      );
      return res;
    } catch (err) {
      showToast(err.message, "error");
      return null;
    }
  }

  function handleLogout() {
    setStoredToken("");
    setUser(null);
    setAccountOpen(false);
    showToast("Logged out successfully.", "info");
  }

  async function handleClaimTrial() {
    try {
      const res = await apiRequest("/api/subscription/claim-trial", { method: "POST" });
      setUser(res.user);
      setPremiumOpen(false);
      showToast("🎁 1-Day Free Premium Trial (24 hrs) activate ho gaya!", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function refreshUserSession() {
    if (!getStoredToken()) return;
    try {
      const res = await apiRequest("/api/auth/me");
      if (res.user) setUser(res.user);
    } catch (_) {}
  }

  async function handleActivatePlan(plan, ref) {
    try {
      const res = await apiRequest("/api/subscription/activate", {
        method: "POST",
        body: JSON.stringify({ planName: plan.name, ref })
      });
      if (res.user) setUser(res.user);
      setPremiumOpen(false);
      showToast(
        `⏳ Payment submitted for verification! (UTR: ${res.payment.utr}) — Verify hote hi Premium active hoga.`,
        "info"
      );
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function toggleLikeCurrent() {
    const song = songs[currentIndex];
    if (!song) return;
    setLikedIds(prev => {
      const next = new Set(prev);
      if (next.has(song.id)) {
        next.delete(song.id);
        showToast("Removed from Liked Songs", "info");
      } else {
        next.add(song.id);
        showToast("❤️ Added to Liked Songs!", "success");
      }
      return next;
    });
  }

  const currentSong = songs[currentIndex] || songs[0];
  const likedList = useMemo(
    () => songs.map((song, index) => ({ song, index })).filter(({ song }) => likedIds.has(song.id)),
    [songs, likedIds]
  );
  const homeTableList = useMemo(() => songs.slice(0, 16).map((song, index) => ({ song, index })), [songs]);
  const fullList = useMemo(() => songs.map((song, index) => ({ song, index })), [songs]);

  const userFirstName = user ? (user.name || "User").trim().split(/\s+/)[0] : "";
  const userInitial = user ? (user.name || user.phone || "U").trim().charAt(0).toUpperCase() : "";
  const isPremiumActive = Boolean(user && user.premium && user.premium.active);
  const isTrialActive = Boolean(isPremiumActive && user.premium.isTrial);
  const pctFill = progress.duration > 0 ? Math.min(100, (progress.current / progress.duration) * 100) : 0;

  return (
    <>
      {/* FULL SCREEN NOW PLAYING (INSTAGRAM REELS STYLE) */}
      {fullPlayerOpen && (
        <div
          className="reels-overlay"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2000,
            background: REEL_GRADIENTS[currentIndex % REEL_GRADIENTS.length],
            transition: "background 0.6s ease",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff"
          }}
        >
          {/* Fixed Top Bar */}
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 2010,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "16px 20px",
              background: "linear-gradient(180deg, rgba(0,0,0,0.7) 0%, transparent 100%)"
            }}
          >
            <button
              className="ctrl-btn"
              onClick={() => setFullPlayerOpen(false)}
              aria-label="Close Full Screen"
              style={{ fontSize: 20, color: "#fff" }}
            >
              <i className="fas fa-chevron-down" />
            </button>
            <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: "#e5e7eb" }}>
              Reels Player
            </span>
            <button
              className="ctrl-btn"
              onClick={() => { setFullPlayerOpen(false); setActiveView("lyrics"); }}
              aria-label="Lyrics"
              style={{ fontSize: 18, color: "#fff" }}
            >
              <i className="fas fa-align-left" />
            </button>
          </div>

          {/* Vertical Snap-Scroll Reels Feed */}
          <div
            ref={reelFeedRef}
            className="no-scrollbar reels-feed"
            onScroll={(e) => {
              if (isProgrammaticScrollRef.current) return;
              const el = e.currentTarget;
              if (reelScrollTimerRef.current) clearTimeout(reelScrollTimerRef.current);
              reelScrollTimerRef.current = setTimeout(() => {
                const idx = Math.round(el.scrollTop / el.clientHeight);
                if (idx >= 0 && idx < songs.length && idx !== currentIndex) {
                  playSong(idx);
                }
              }, 120);
            }}
            style={{
              overflowY: "auto",
              scrollSnapType: "y mandatory"
            }}
          >
            {songs.slice(0, 20).map((song, idx) => {
              const isCurrent = currentSong.id === song.id;
              return (
                <div
                  key={song.id}
                  data-reel-index={idx}
                  style={{
                    position: "relative",
                    height: "100vh",
                    scrollSnapAlign: "start",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    padding: "70px 24px max(110px, env(safe-area-inset-bottom, 110px))",
                    overflow: "hidden"
                  }}
                >
                  <img
                    src={song.cover}
                    alt=""
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      inset: 0,
                      zIndex: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      filter: "blur(45px) brightness(0.32) saturate(1.3)",
                      transform: "scale(1.15)",
                      pointerEvents: "none"
                    }}
                  />

                  <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 16, margin: "12px 0 auto" }}>
                    <img
                      src={song.cover}
                      alt={song.title}
                      style={{
                        width: "min(76vw, 310px)",
                        height: "min(76vw, 310px)",
                        borderRadius: 14,
                        objectFit: "cover",
                        boxShadow: "0 16px 48px rgba(0,0,0,0.65)"
                      }}
                    />
                    <div style={{ width: "min(88vw, 360px)", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10 }}>
                      <div style={{ width: "100%", minWidth: 0 }}>
                        <div style={{ fontSize: 22, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {song.title}
                        </div>
                        <div style={{ fontSize: 15, color: "#b3b3b3", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {song.artist}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 18 }}>
                        <button
                          className="like-btn"
                          onClick={() => {
                            const shareText = `🎵 ${song.title} - ${song.artist}\n${window.location.origin}`;
                            if (navigator.share) {
                              navigator.share({ title: song.title, text: shareText, url: window.location.origin }).catch(() => {});
                            } else if (navigator.clipboard) {
                              navigator.clipboard.writeText(shareText).then(() => showToast("🔗 Song link copied!", "success")).catch(() => {});
                            }
                          }}
                          aria-label="Share Song"
                          style={{ fontSize: 20 }}
                        >
                          <i className="fas fa-share-alt" />
                        </button>
                        <button
                          className={`like-btn ${likedIds.has(song.id) ? "liked" : ""}`}
                          onClick={() => toggleLikeCurrent()}
                          aria-label="Like Song"
                          style={{ fontSize: 22 }}
                        >
                          <i className={`${likedIds.has(song.id) ? "fas" : "far"} fa-heart`} />
                        </button>
                      </div>
                    </div>
                    <div className={`eq-bars ${isCurrent && isPlaying ? "" : "paused"}`} aria-hidden="true">
                      <span className="eq-bar" style={{ animationDelay: "0s" }} />
                      <span className="eq-bar" style={{ animationDelay: "0.15s" }} />
                      <span className="eq-bar" style={{ animationDelay: "0.3s" }} />
                      <span className="eq-bar" style={{ animationDelay: "0.1s" }} />
                      <span className="eq-bar" style={{ animationDelay: "0.25s" }} />
                    </div>
                  </div>

                  <div style={{ position: "relative", zIndex: 1, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
                    <div className="progress-container" style={{ width: "100%", display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="time" style={{ minWidth: 36, textAlign: "right" }}>{isCurrent ? formatTime(progress.current) : "0:00"}</span>
                      <div
                        className="progress-bar-wrap"
                        style={{ flex: 1 }}
                        onClick={seekToPct}
                        onTouchStart={seekToPct}
                        onTouchMove={seekToPct}
                      >
                        <div className="progress-bar-bg">
                          <div className="progress-bar-fill" style={{ width: `${isCurrent ? pctFill : 0}%` }} />
                        </div>
                      </div>
                      <span className="time" style={{ minWidth: 36 }}>{isCurrent && progress.duration ? formatTime(progress.duration) : song.duration}</span>
                    </div>

                    <div className="controls" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-around" }}>
                      <button className={`ctrl-btn ${isShuffle ? "active" : ""}`} onClick={() => setIsShuffle(s => !s)} aria-label="Shuffle"><i className="fas fa-random" /></button>
                      <button className="ctrl-btn" onClick={handlePrev} aria-label="Previous" style={{ fontSize: 24 }}><i className="fas fa-step-backward" /></button>
                      <button
                        className="play-pause-btn"
                        onClick={() => (isCurrent ? togglePlay() : playSong(idx))}
                        aria-label="Play or Pause"
                        style={{ width: 56, height: 56, fontSize: 22 }}
                      >
                        <i className={`fas ${isCurrent && isPlaying ? "fa-pause" : "fa-play"}`} />
                      </button>
                      <button className="ctrl-btn" onClick={handleNext} aria-label="Next" style={{ fontSize: 24 }}><i className="fas fa-step-forward" /></button>
                      <button className={`ctrl-btn ${isRepeat ? "active" : ""}`} onClick={() => setIsRepeat(r => !r)} aria-label="Repeat"><i className="fas fa-redo" /></button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TOASTS */}
      <div className="toast-container">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span>{t.type === "error" ? "❌" : t.type === "info" ? "ℹ️" : "✅"}</span>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {/* MODALS */}
      <AuthModal
        isOpen={authModal.open}
        initialTab={authModal.tab}
        otpEnabled={otpEnabled}
        onClose={() => setAuthModal(p => ({ ...p, open: false }))}
        onSignup={handleSignup}
        onLogin={handleLogin}
        onSendOtp={handleSendOtp}
      />
      <AccountModal
        isOpen={accountOpen}
        user={user}
        likedCount={likedIds.size}
        onClose={() => setAccountOpen(false)}
        onOpenPremium={() => setPremiumOpen(true)}
        onLogout={handleLogout}
      />
      <PremiumModal
        isOpen={premiumOpen}
        user={user}
        upiId={upiId}
        plans={plans}
        onClose={() => setPremiumOpen(false)}
        onOpenSignup={() => { setPremiumOpen(false); setAuthModal({ open: true, tab: "signup" }); }}
        onClaimTrial={handleClaimTrial}
        onActivatePlan={handleActivatePlan}
        onToast={showToast}
      />
      <SleepModal
        isOpen={sleepOpen}
        timerLeftSec={timerLeftSec}
        onSetTimer={mins => { setTimerLeftSec(mins * 60); setSleepOpen(false); showToast(`⏱ Sleep timer set: ${mins} min`, "success"); }}
        onCancelTimer={() => { setTimerLeftSec(0); setSleepOpen(false); showToast("Sleep timer cancelled!", "info"); }}
        onClose={() => setSleepOpen(false)}
      />
      <YtKeyModal
        isOpen={ytModalOpen}
        apiKey={ytApiKeyState}
        onSave={val => {
          if (!val.trim()) { showToast("Valid YouTube API key paste karein!", "error"); return; }
          setYtApiKey(val);
          setYtApiKeyState(val.trim());
          setYtModalOpen(false);
          showToast("✅ YouTube API Key saved!", "success");
        }}
        onClear={() => {
          setYtApiKey("");
          setYtApiKeyState("");
          showToast("YouTube API key removed.", "info");
        }}
        onClose={() => setYtModalOpen(false)}
      />

      {/* APP SHELL */}
      <div className="app">
        <div className={`sidebar-backdrop ${sidebarOpen ? "show" : ""}`} onClick={() => setSidebarOpen(false)} />

        <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} aria-label="Primary Navigation">
          <div className="sidebar-top-row">
            <div className="logo">
              <svg viewBox="0 0 168 168" className="spotify-logo" aria-hidden="true">
                <path d="M83.996 0.277C37.747 0.277 0.253 37.77 0.253 84.019c0 46.252 37.494 83.741 83.743 83.741 46.254 0 83.744-37.489 83.744-83.741 0-46.246-37.49-83.738-83.744-83.738v-.004zm38.404 120.78a5.217 5.217 0 01-7.18 1.73c-19.662-12.01-44.414-14.73-73.564-8.07a5.222 5.222 0 01-6.249-3.93 5.213 5.213 0 013.926-6.25c31.9-7.291 59.263-4.15 81.337 9.34 2.46 1.51 3.24 4.72 1.73 7.18zm10.25-22.805c-1.89 3.075-5.91 4.045-8.98 2.155-22.51-13.839-56.823-17.846-83.448-9.764-3.453 1.043-7.1-.903-8.148-4.35a6.538 6.538 0 014.354-8.143c30.413-9.228 68.222-4.758 94.072 11.127 3.07 1.89 4.04 5.91 2.15 8.976v-.001zm.88-23.744c-26.99-16.031-71.52-17.505-97.289-9.684-4.138 1.255-8.514-1.081-9.768-5.219a7.835 7.835 0 015.221-9.771c29.581-8.98 78.756-7.245 109.83 11.202a7.823 7.823 0 012.74 10.733c-2.2 3.722-7.02 4.949-10.73 2.739z" />
              </svg>
              <span className="logo-text">Spotify</span>
            </div>
            <button className="sidebar-close-btn" onClick={() => setSidebarOpen(false)} aria-label="Close Menu">
              <i className="fas fa-times" />
            </button>
          </div>

          <nav className="nav-links">
            {[
              { id: "home", icon: "fa-home", label: "Home" },
              { id: "search", icon: "fa-search", label: "Search" },
              { id: "reels", icon: "fa-film", label: "Reels" },
              { id: "library", icon: "fa-book", label: "Your Library" },
              { id: "liked", icon: "fa-heart", label: "Liked Songs" },
              { id: "queue", icon: "fa-list", label: "Queue" },
              { id: "lyrics", icon: "fa-music", label: "Lyrics" }
            ].map(item => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeView === item.id ? "active" : ""}`}
                onClick={() => { setActiveView(item.id); setSidebarOpen(false); }}
              >
                <i className={`fas ${item.icon}`} /> {item.label}
              </button>
            ))}
          </nav>

          <div className="sidebar-divider" />

          <div className="playlist-section">
            <div className="playlist-header">
              <span>PLAYLISTS</span>
              <button className="add-btn" onClick={() => showToast("Playlist created! 🎵", "success")}><i className="fas fa-plus" /></button>
            </div>
            <ul className="playlist-list">
              {SIDEBAR_PLAYLISTS.map(pl => (
                <li key={pl.name} onClick={() => { playSong(pl.songIndex); setSidebarOpen(false); }}>{pl.name}</li>
              ))}
            </ul>
          </div>

          <div className="sidebar-bottom">
            <button className="sidebar-tool-btn" onClick={() => { setYtModalOpen(true); setSidebarOpen(false); }}>
              <i className="fab fa-youtube" style={{ color: "#ff4444" }} /> Full Songs (YT)
              {ytApiKeyState && <span className="timer-badge">ON</span>}
            </button>
            <button className="sidebar-tool-btn" onClick={() => setIsDark(d => !d)}>
              <i className={`fas ${isDark ? "fa-moon" : "fa-sun"}`} /> <span>{isDark ? "Dark Mode" : "Light Mode"}</span>
            </button>
            <button className="sidebar-tool-btn" onClick={() => { setSleepOpen(true); setSidebarOpen(false); }}>
              <i className="fas fa-moon" /> Sleep Timer
              {timerLeftSec > 0 && <span className="timer-badge">{Math.ceil(timerLeftSec / 60)}m</span>}
            </button>
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="main-content">
          <div className="topbar">
            <button className="menu-toggle-btn" onClick={() => setSidebarOpen(o => !o)} aria-label="Open Menu">
              <i className="fas fa-bars" />
            </button>
            <div className="nav-arrows">
              <button
                className="arrow-btn"
                onClick={() => canGoBack && setHistoryIndex(i => i - 1)}
                disabled={!canGoBack}
                style={{ opacity: canGoBack ? 1 : 0.4, cursor: canGoBack ? "pointer" : "default" }}
                aria-label="Back"
              ><i className="fas fa-chevron-left" /></button>
              <button
                className="arrow-btn"
                onClick={() => canGoForward && setHistoryIndex(i => i + 1)}
                disabled={!canGoForward}
                style={{ opacity: canGoForward ? 1 : 0.4, cursor: canGoForward ? "pointer" : "default" }}
                aria-label="Forward"
              ><i className="fas fa-chevron-right" /></button>
            </div>
            <div className="search-bar">
              <i className="fas fa-search search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onFocus={() => setActiveView("search")}
                placeholder="Search songs, artists, or paste YouTube URL..."
              />
            </div>
            <div className="topbar-right">
              <button
                className={`premium-pill-btn ${isPremiumActive ? "active-premium" : ""}`}
                onClick={() => { refreshUserSession(); setPremiumOpen(true); }}
                title="Spotify Premium"
              >
                <i className={`fas ${isTrialActive ? "fa-gift" : "fa-crown"}`} />{" "}
                <span>{isTrialActive ? "1-Day Free" : "Premium"}</span>
              </button>
              <button
                className={`signup-btn ${user ? "user-pill" : ""}`}
                onClick={() => {
                  if (user) {
                    refreshUserSession();
                    setAccountOpen(true);
                  } else {
                    setAuthModal({ open: true, tab: "signup" });
                  }
                }}
              >
                {user ? (
                  <>
                    <span className="user-avatar-dot">{userInitial}</span>
                    <span>{userFirstName}</span>
                  </>
                ) : (
                  "Sign Up"
                )}
              </button>
            </div>
          </div>

          {activeView === "home" && (
            <div className="view">
              <div className="banner">
                <div className="banner-text">
                  <p className="banner-sub">🎵 Pure Hindi Playlist</p>
                  <h1 className="banner-title">Bollywood Hits 🌙</h1>
                  <p className="banner-desc">100% Full Hindi Songs &amp; 90s Evergreen Classics!</p>
                  <div className="banner-btns">
                    <button className="play-featured-btn" onClick={() => playSong(0)}><i className="fas fa-play" /> Play All</button>
                    <button className="outline-btn" onClick={() => setActiveView("liked")}><i className="fas fa-heart" /> Liked Songs</button>
                  </div>
                </div>
                <img src="https://picsum.photos/seed/banner/420/230" className="banner-img" alt="banner" />
              </div>

              <div className="section-title">Quick Picks</div>
              <div className="cards-grid">
                {songs.slice(0, 5).map((song, i) => (
                  <div key={song.id} className="playlist-card" onClick={() => playSong(i)}>
                    <div className="card-img-wrap">
                      <img src={song.cover} alt={song.title} />
                      <button className="card-play-btn" onClick={e => { e.stopPropagation(); playSong(i); }}><i className="fas fa-play" /></button>
                    </div>
                    <p className="card-name">{song.title}</p>
                    <p className="card-desc">{song.artist}</p>
                  </div>
                ))}
              </div>

              <div className="section-title" style={{ marginTop: 28 }}>
                📻 90s Evergreen Bollywood Hits
                <button className="see-all-btn" onClick={() => playSong(10)}>Play 90s</button>
              </div>
              <div className="cards-grid">
                {songs.slice(10, 16).map((song, idx) => (
                  <div key={song.id} className="playlist-card" onClick={() => playSong(10 + idx)}>
                    <div className="card-img-wrap">
                      <img src={song.cover} alt={song.title} />
                      <button className="card-play-btn" onClick={e => { e.stopPropagation(); playSong(10 + idx); }}><i className="fas fa-play" /></button>
                    </div>
                    <p className="card-name">{song.title}</p>
                    <p className="card-desc">{song.artist}</p>
                  </div>
                ))}
              </div>

              <div className="section-title" style={{ marginTop: 28 }}>
                Popular Songs
                <button className="see-all-btn" onClick={() => setActiveView("library")}>See all</button>
              </div>
              <SongTable list={homeTableList} currentIndex={currentIndex} isPlaying={isPlaying} onPlay={playSong} />
            </div>
          )}

          {activeView === "search" && (
            <div className="view">
              <div className="view-header"><h2>Search</h2></div>
              {!searchQuery.trim() ? (
                <div className="search-hint"><i className="fas fa-search fa-3x" /><p>Search karo koi bhi song, artist ya YouTube link paste karo!</p></div>
              ) : searchResults.length === 0 ? (
                <div className="search-hint">
                  <i className={`fas ${searchLoading ? "fa-spinner fa-spin" : "fa-search"} fa-2x`} />
                  <p>{searchLoading ? "Songs search ho rahe hain..." : `"${searchQuery}" nahi mila 😔`}</p>
                </div>
              ) : (
                <>
                  <div className="search-results-title">
                    "{searchQuery}" ke results ({searchResults.length})
                    <span className={`search-api-badge ${searchMode === "yt" ? "yt" : ""}`}>
                      {searchMode === "yt" ? "Full Songs • YouTube" : "30s Previews • iTunes"}
                    </span>
                  </div>
                  <SongTable list={searchResults} currentIndex={currentIndex} isPlaying={isPlaying} onPlay={playSong} />
                  {searchNextPage && (
                    <div className="load-more-wrap">
                      <button className="outline-btn" disabled={searchLoading} onClick={loadMoreResults}>
                        {searchLoading ? "Loading..." : "+ Load More Songs"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeView === "library" && (
            <div className="view">
              <div className="view-header"><h2>Your Library</h2><span className="song-count">{songs.length} songs</span></div>
              <SongTable list={fullList} currentIndex={currentIndex} isPlaying={isPlaying} onPlay={playSong} />
            </div>
          )}

          {activeView === "liked" && (
            <div className="view">
              <div className="liked-header">
                <div className="liked-icon"><i className="fas fa-heart" /></div>
                <div>
                  <p className="liked-label">PLAYLIST</p>
                  <h2 className="liked-title">Liked Songs</h2>
                  <p className="liked-count">{likedList.length} songs</p>
                </div>
              </div>
              <div className="liked-actions">
                <button className="play-featured-btn" onClick={() => likedList[0] ? playSong(likedList[0].index) : showToast("Koi liked song nahi hai!", "error")}>
                  <i className="fas fa-play" /> Play
                </button>
                <button className="outline-btn" onClick={() => {
                  if (!likedList.length) return showToast("Koi liked song nahi hai!", "error");
                  setIsShuffle(true);
                  playSong(likedList[Math.floor(Math.random() * likedList.length)].index);
                }}>
                  <i className="fas fa-random" /> Shuffle
                </button>
              </div>
              {likedList.length > 0 ? (
                <SongTable list={likedList} currentIndex={currentIndex} isPlaying={isPlaying} onPlay={playSong} />
              ) : (
                <div className="empty-state"><i className="fas fa-heart fa-3x" /><p>Koi liked song nahi hai!</p></div>
              )}
            </div>
          )}

          {activeView === "queue" && (
            <div className="view">
              <div className="view-header">
                <h2><i className="fas fa-list" /> Queue</h2>
                <button className="outline-btn sm" onClick={() => { setQueue([]); showToast("Queue cleared!", "info"); }}><i className="fas fa-trash" /> Clear</button>
              </div>
              <div className="queue-section">
                <h4 className="queue-label">Now Playing</h4>
                <div className="queue-item" onClick={() => playSong(currentIndex)}>
                  <img src={currentSong.cover} alt={currentSong.title} />
                  <div className="queue-item-info">
                    <div className="q-title" style={{ color: "var(--green)" }}>{currentSong.title}</div>
                    <div className="q-artist">{currentSong.artist}</div>
                  </div>
                </div>
                <h4 className="queue-label" style={{ marginTop: 20 }}>Next Up</h4>
                {(queue.length > 0 ? queue : Array.from({ length: 5 }, (_, k) => (currentIndex + k + 1) % songs.length)).map((idx, qi) => {
                  const s = songs[idx];
                  if (!s) return null;
                  return (
                    <div key={`${s.id}_${qi}`} className="queue-item" onClick={() => playSong(idx)}>
                      <img src={s.cover} alt={s.title} />
                      <div className="queue-item-info">
                        <div className="q-title">{s.title}</div>
                        <div className="q-artist">{s.artist}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeView === "reels" && (
            <div
              style={{
                height: "calc(100vh - 180px)",
                overflowY: "auto",
                scrollSnapType: "y mandatory",
                borderRadius: 14,
                background: "#000"
              }}
            >
              {songs.slice(0, 20).map((song, idx) => {
                const isCurrent = currentSong.id === song.id;
                return (
                  <div
                    key={song.id}
                    style={{
                      position: "relative",
                      height: "100%",
                      minHeight: 420,
                      scrollSnapAlign: "start",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "flex-end",
                      padding: "24px",
                      overflow: "hidden",
                      background: "#121212"
                    }}
                  >
                    <img
                      src={song.cover}
                      alt=""
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        filter: "blur(24px) brightness(0.4)",
                        transform: "scale(1.1)"
                      }}
                    />
                    <div style={{ position: "relative", zIndex: 2, display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <img
                          src={song.cover}
                          alt={song.title}
                          style={{ width: 140, height: 140, borderRadius: 12, objectFit: "cover", marginBottom: 14, boxShadow: "0 10px 30px rgba(0,0,0,0.6)" }}
                        />
                        <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginBottom: 4 }}>{song.title}</div>
                        <div style={{ fontSize: 15, color: "#d1d5db", marginBottom: 12 }}>{song.artist}</div>
                        <button
                          className="green-btn"
                          onClick={() => (isCurrent ? togglePlay() : playSong(idx))}
                        >
                          <i className={`fas ${isCurrent && isPlaying ? "fa-pause" : "fa-play"}`} />{" "}
                          {isCurrent && isPlaying ? "Pause" : "Play Reel"}
                        </button>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
                        <button
                          className={`like-btn ${likedIds.has(song.id) ? "liked" : ""}`}
                          onClick={() => toggleLikeCurrent()}
                          aria-label="Like Reel"
                          style={{ fontSize: 24, color: likedIds.has(song.id) ? "#1db954" : "#fff" }}
                        >
                          <i className={`${likedIds.has(song.id) ? "fas" : "far"} fa-heart`} />
                        </button>
                        <button
                          className="like-btn"
                          onClick={() => {
                            const shareText = `🎵 ${song.title} - ${song.artist}\n${window.location.origin}`;
                            if (navigator.share) {
                              navigator.share({ title: song.title, text: shareText, url: window.location.origin }).catch(() => {});
                            } else if (navigator.clipboard) {
                              navigator.clipboard.writeText(shareText).then(() => showToast("🔗 Song link copied!", "success")).catch(() => {});
                            }
                          }}
                          aria-label="Share Reel"
                          style={{ fontSize: 22, color: "#fff" }}
                        >
                          <i className="fas fa-share-alt" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeView === "lyrics" && (
            <div className="view">
              <div className="lyrics-container">
                <div className="lyrics-song-info">
                  <img src={currentSong.cover} alt={currentSong.title} className="lyrics-cover" />
                  <div>
                    <h2>{currentSong.title}</h2>
                    <p className="lyrics-artist">{currentSong.artist}</p>
                  </div>
                </div>
                <div className="lyrics-box">
                  {(currentSong.lyrics || "").split("\n").map((line, i) => (
                    <p key={i}>{line || "\u00A0"}</p>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* PLAYER BAR */}
      <footer className="player">
        <div className="player-left">
          <img
            src={currentSong.cover}
            alt={currentSong.title}
            className="player-cover"
            style={{ cursor: "pointer" }}
            onClick={() => setFullPlayerOpen(true)}
          />
          <div className="player-info" style={{ cursor: "pointer" }} onClick={() => setFullPlayerOpen(true)}>
            <span className="player-title">{currentSong.title}</span>
            <span className="player-artist">{currentSong.artist}</span>
          </div>
          <div className="player-left-actions">
            <button className={`like-btn ${likedIds.has(currentSong.id) ? "liked" : ""}`} onClick={toggleLikeCurrent} aria-label="Like Song">
              <i className={`${likedIds.has(currentSong.id) ? "fas" : "far"} fa-heart`} />
            </button>
            <button className="like-btn" onClick={() => setActiveView("lyrics")} aria-label="Show Lyrics">
              <i className="fas fa-align-left" />
            </button>
            <button className="like-btn" onClick={() => setFullPlayerOpen(true)} aria-label="Full Screen Player">
              <i className="fas fa-expand-alt" />
            </button>
          </div>
        </div>

        <div className="player-center">
          <div className="controls">
            <button className={`ctrl-btn ${isShuffle ? "active" : ""}`} onClick={() => setIsShuffle(s => !s)} aria-label="Shuffle"><i className="fas fa-random" /></button>
            <button className="ctrl-btn" onClick={handlePrev} aria-label="Previous"><i className="fas fa-step-backward" /></button>
            <button className="play-pause-btn" onClick={togglePlay} aria-label="Play or Pause">
              <i className={`fas ${isPlaying ? "fa-pause" : "fa-play"}`} />
            </button>
            <button className="ctrl-btn" onClick={handleNext} aria-label="Next"><i className="fas fa-step-forward" /></button>
            <button className={`ctrl-btn ${isRepeat ? "active" : ""}`} onClick={() => setIsRepeat(r => !r)} aria-label="Repeat"><i className="fas fa-redo" /></button>
          </div>
          <div className="progress-container">
            <span className="time">{formatTime(progress.current)}</span>
            <div
              className="progress-bar-wrap"
              onClick={seekToPct}
              onTouchStart={seekToPct}
              onTouchMove={seekToPct}
            >
              <div className="progress-bar-bg">
                <div className="progress-bar-fill" style={{ width: `${pctFill}%` }} />
              </div>
            </div>
            <span className="time">{progress.duration ? formatTime(progress.duration) : currentSong.duration}</span>
          </div>
        </div>

        <div className="player-right">
          <canvas ref={canvasRef} id="visualizer" width={80} height={40} />
          <button className="ctrl-btn" onClick={() => updateVolume(isMuted ? 70 : 0)} aria-label="Mute">
            <i className={`fas ${volume === 0 ? "fa-volume-mute" : volume < 50 ? "fa-volume-down" : "fa-volume-up"}`} />
          </button>
          <div className="volume-wrap">
            <input type="range" min={0} max={100} value={volume} onChange={e => updateVolume(e.target.value)} aria-label="Volume" />
          </div>
          <button className="ctrl-btn" onClick={() => setSleepOpen(true)} aria-label="Sleep Timer"><i className="fas fa-moon" /></button>
          <button className="ctrl-btn" onClick={() => setActiveView("queue")} aria-label="Queue"><i className="fas fa-list" /></button>
        </div>
      </footer>

      {/* MOBILE BOTTOM NAV */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        {[
          { id: "home", icon: "fa-home", label: "Home" },
          { id: "search", icon: "fa-search", label: "Search" },
          { id: "library", icon: "fa-book", label: "Library" },
          { id: "liked", icon: "fa-heart", label: "Liked" },
          { id: "queue", icon: "fa-list", label: "Queue" }
        ].map(n => (
          <button key={n.id} type="button" className={`mobile-nav-item ${activeView === n.id ? "active" : ""}`} onClick={() => setActiveView(n.id)}>
            <i className={`fas ${n.icon}`} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>

      <div className="yt-player-wrap" aria-hidden="true"><div id="ytPlayer" /></div>
      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (activeEngineRef.current !== "audio" || !audioRef.current) return;
          setProgress({ current: audioRef.current.currentTime || 0, duration: audioRef.current.duration || 0 });
        }}
        onEnded={() => {
          if (activeEngineRef.current !== "audio") return;
          if (isRepeat && audioRef.current) { audioRef.current.currentTime = 0; audioRef.current.play().catch(() => {}); }
          else handleNext();
        }}
      />
    </>
  );
}
