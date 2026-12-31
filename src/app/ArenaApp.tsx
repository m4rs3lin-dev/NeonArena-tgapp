"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import GameBoard from "@/app/GameBoard";
import type { ArenaPreferences, ArenaSession, MatchView } from "@/lib/client-types";
import type { GameId, MatchMode } from "@/lib/games/types";

const GAME_CARDS: Array<{ id: GameId; title: string; subtitle: string; symbol: string; color: string; players: string; accent: string }> = [
  { id: "chess", title: "Шахматы", subtitle: "Мат за три хода?", symbol: "♞", color: "cyan", players: "1 248", accent: "Стратегия" },
  { id: "checkers", title: "Шашки", subtitle: "Твой ход, чемпион", symbol: "◉", color: "magenta", players: "824", accent: "Классика" },
  { id: "durak", title: "Дурак", subtitle: "Козырь в рукаве", symbol: "♠", color: "gold", players: "1 509", accent: "Карты" },
  { id: "twentyone", title: "21", subtitle: "Остановиться или рискнуть?", symbol: "21", color: "lime", players: "643", accent: "Карты" },
];

const GAME_SHORT: Record<GameId, string> = { chess: "Шахматы", checkers: "Шашки", durak: "Дурак", twentyone: "21" };
const DEFAULT_PREFS: ArenaPreferences = {
  theme: "cyan", customColor: "#51e8ff", glow: 65, boardSkin: "neon", pieceSkin: "classic", cardBack: "nebula", background: "void", sound: true, haptics: true, animations: true,
};
const THEME_COLORS: Record<string, string> = { cyan: "#5cecff", magenta: "#ff5ac8", lime: "#c1ff68", gold: "#ffc95c", custom: "#51e8ff" };

type Tab = "arena" | "leaderboard" | "history" | "profile";
type LeaderboardRow = { userId: string; rating: number; gamesPlayed: number; wins: number; firstName: string; lastName: string | null; username: string | null; photoUrl: string | null; place: number; name: string };
type HistoryItem = { id: string; game: GameId; mode: string; status: string; outcome: string; opponent: { id: string; firstName: string; lastName?: string | null; username?: string | null; photoUrl?: string | null }; resultReason: string | null; createdAt: string; finishedAt: string | null; rated: boolean };
type ProfileData = { games: Array<{ game: GameId; label: string; rating: number; gamesPlayed: number; wins: number; draws: number; losses: number }> };

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        initDataUnsafe?: { start_param?: string };
        ready?: () => void;
        expand?: () => void;
        HapticFeedback?: { impactOccurred?: (style: "light" | "medium" | "heavy") => void; notificationOccurred?: (type: "error" | "success" | "warning") => void };
      };
    };
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...init, headers, credentials: "same-origin", cache: "no-store" });
  const payload = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(payload.error || "Что-то пошло не так");
  return payload;
}

function initials(name?: string | null) {
  return (name || "NA").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "NA";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function displayName(user: { firstName?: string; lastName?: string | null; username?: string | null } | null | undefined) {
  if (!user) return "Соперник";
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || (user.username ? `@${user.username}` : "Игрок арены");
}

function Avatar({ name, photo, size = "normal" }: { name: string; photo?: string | null; size?: "normal" | "small" | "large" }) {
  return <span className={`avatar avatar-${size}`}>{photo ? <img src={photo} alt="" /> : <span>{initials(name)}</span>}</span>;
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    arena: "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zm0 3.1L6.8 9v6L12 18l5.2-3V9L12 6.1zM9 10h6v4H9z",
    cup: "M7 3h10v3h4v3a5 5 0 01-4.4 4.96A5 5 0 0113 17.9V20h4v2H7v-2h4v-2.1a5 5 0 01-3.6-3.94A5 5 0 013 9V6h4V3zm0 5H5v1a3 3 0 002.27 2.9A5 5 0 017 11V8zm10 0v3a5 5 0 01-.27.9A3 3 0 0019 9V8h-2z",
    history: "M12 4a8 8 0 107.93 9h-2.02A6 6 0 1112 6c1.66 0 3.14.68 4.22 1.78L13 11h7V4l-2.36 2.36A7.97 7.97 0 0012 4zm-1 4v5l4 2.4 1-1.64-3-1.76V8h-2z",
    user: "M12 12a4 4 0 100-8 4 4 0 000 8zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z",
    bolt: "M13 2L4 14h6l-1 8 11-13h-7l1-7z",
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name] || paths.arena} fill="currentColor" /></svg>;
}

export default function ArenaApp() {
  const [tab, setTab] = useState<Tab>("arena");
  const [session, setSession] = useState<ArenaSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeMatch, setActiveMatch] = useState<MatchView | null>(null);
  const [selectedGame, setSelectedGame] = useState<GameId | null>(null);
  const [mode, setMode] = useState<MatchMode>("ranked");
  const [timeControl, setTimeControl] = useState("5+0");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [leaderGame, setLeaderGame] = useState<GameId>("chess");
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [historyFilter, setHistoryFilter] = useState<GameId | "all">("all");
  const saveTimer = useRef<number | null>(null);
  const pollTimer = useRef<number | null>(null);
  const audioContext = useRef<AudioContext | null>(null);

  const prefs = session?.preferences || DEFAULT_PREFS;
  const ratingFor = useCallback((game: GameId) => session?.ratings.find((rating) => rating.game === game)?.rating ?? 1000, [session]);
  const activeInfo = useMemo(() => GAME_CARDS.find((game) => game.id === activeMatch?.game), [activeMatch?.game]);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((current) => current === message ? "" : current), 3200);
  }, []);

  const playSound = useCallback((kind: "move" | "win" | "error" = "move") => {
    if (!prefs.sound || typeof window === "undefined" || !("AudioContext" in window)) return;
    try {
      const context = audioContext.current || new window.AudioContext();
      audioContext.current = context;
      void context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const frequency = kind === "win" ? 760 : kind === "error" ? 235 : 420;
      oscillator.type = kind === "error" ? "triangle" : "sine";
      oscillator.frequency.setValueAtTime(frequency, context.currentTime);
      gain.gain.setValueAtTime(kind === "win" ? 0.045 : 0.026, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + (kind === "win" ? 0.19 : 0.09));
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + (kind === "win" ? 0.2 : 0.1));
    } catch {
      // Audio can be unavailable in some embedded WebViews; gameplay remains unaffected.
    }
  }, [prefs.sound]);

  const applyTheme = useCallback((settings: ArenaPreferences) => {
    if (typeof document === "undefined") return;
    const color = settings.theme === "custom" ? settings.customColor : THEME_COLORS[settings.theme] || THEME_COLORS.cyan;
    const numeric = Number.parseInt(color.replace("#", ""), 16);
    const rgb = `${(numeric >> 16) & 255}, ${(numeric >> 8) & 255}, ${numeric & 255}`;
    const root = document.documentElement;
    root.style.setProperty("--neon", color);
    root.style.setProperty("--neon-rgb", rgb);
    root.style.setProperty("--glow-level", String(settings.glow / 100));
    root.dataset.theme = settings.theme;
    root.dataset.background = settings.background;
    root.dataset.board = settings.boardSkin;
    root.dataset.pieces = settings.pieceSkin;
    root.dataset.cardback = settings.cardBack;
    root.dataset.noAnimations = settings.animations ? "false" : "true";
  }, []);

  useEffect(() => {
    applyTheme(prefs);
  }, [applyTheme, prefs]);

    useEffect(() => {
    let alive = true;
    async function initialize() {
      try {
        // Даем скрипту Telegram время загрузиться
        for (let i = 0; i < 20; i++) {
          if (window.Telegram?.WebApp?.initData !== undefined) break;
          await new Promise((r) => setTimeout(r, 300));
        }
        window.Telegram?.WebApp?.ready?.();
        window.Telegram?.WebApp?.expand?.();
        
        const initData = window.Telegram?.WebApp?.initData || "";
        console.log("TG initData length:", initData.length);

        let sessionData: ArenaSession | null = null;
        try {
          sessionData = await requestJson<ArenaSession>("/api/session");
        } catch {
          let authBody: Record<string, unknown> | null = initData ? { initData } : null;
          if (!authBody && process.env.NEXT_PUBLIC_ENABLE_DEV_AUTH === "true") {
            const devId = new URLSearchParams(window.location.search).get("dev") || "local";
            authBody = { development: true, devId };
          }
          if (!authBody) {
            console.log("Нет initData, auth не вызван. initData:", initData.slice(0,30));
            // Не кидаем ошибку, просто остаемся без сессии - ниже покажем подсказку
          } else {
            await requestJson("/api/auth", { method: "POST", body: JSON.stringify(authBody) });
            sessionData = await requestJson<ArenaSession>("/api/session");
          }
        }
        if (!alive) return;
        if (sessionData) {
          setSession(sessionData);
          try {
            const current = await requestJson<{ match: MatchView | null }>("/api/matches");
            if (alive) setActiveMatch(current.match);
          } catch {
            // An empty queue is expected for a new player.
          }
          // start_param is used only to locate an invite; the server authenticates identity and validates the invite code.
          const query = new URLSearchParams(window.location.search);
          const rawStart = query.get("invite") || window.Telegram?.WebApp?.initDataUnsafe?.start_param || "";
          const inviteCode = rawStart.startsWith("match_") ? rawStart.slice(6) : rawStart;
          if (inviteCode && /^[a-zA-Z0-9_-]{4,40}$/.test(inviteCode)) {
            try {
              const joined = await requestJson<{ match: MatchView }>("/api/matches", { method: "POST", body: JSON.stringify({ inviteCode }) });
              if (alive) setActiveMatch(joined.match);
              window.history.replaceState({}, "", window.location.pathname);
            } catch (error) {
              if (alive) flash(error instanceof Error ? error.message : "Приглашение недоступно");
            }
          }
        }
      } catch (error) {
        if (alive) flash(error instanceof Error ? error.message : "Не удалось открыть Neon Arena");
      } finally {
        if (alive) setAuthReady(true);
      }
    }
    void initialize();
    return () => { alive = false; };
  }, [flash]);

  useEffect(() => {
    if (!session || !activeMatch || !["active", "waiting"].includes(activeMatch.status)) return;
    let alive = true;
    const poll = async () => {
      try {
        const data = await requestJson<{ match: MatchView }>(`/api/matches/${activeMatch.id}`);
        if (alive && data.match) setActiveMatch(data.match);
      } catch {
        // Polling resumes automatically on the next tick; transient network loss is tolerated.
      }
    };
    pollTimer.current = window.setInterval(poll, 1900);
    return () => {
      alive = false;
      if (pollTimer.current) window.clearInterval(pollTimer.current);
    };
  }, [session, activeMatch?.id, activeMatch?.status]);

  useEffect(() => {
    if (tab !== "leaderboard" || !session) return;
    let alive = true;
    requestJson<{ rows: LeaderboardRow[] }>(`/api/leaderboard?game=${leaderGame}`).then((data) => { if (alive) setLeaderboard(data.rows); }).catch((error) => flash(error.message));
    return () => { alive = false; };
  }, [tab, leaderGame, session, flash]);

  useEffect(() => {
    if (tab !== "history" || !session) return;
    let alive = true;
    const query = historyFilter === "all" ? "" : `?game=${historyFilter}`;
    requestJson<{ items: HistoryItem[] }>(`/api/history${query}`).then((data) => { if (alive) setHistory(data.items); }).catch((error) => flash(error.message));
    return () => { alive = false; };
  }, [tab, historyFilter, session, flash]);

  useEffect(() => {
    if (tab !== "profile" || !session) return;
    let alive = true;
    requestJson<ProfileData>("/api/profile").then((data) => { if (alive) setProfileData(data); }).catch(() => undefined);
    return () => { alive = false; };
  }, [tab, session]);

  const signIn = useCallback(async () => {
    try {
      const initData = window.Telegram?.WebApp?.initData;
      const body = initData ? { initData } : { development: true, devId: new URLSearchParams(window.location.search).get("dev") || "local" };
      await requestJson("/api/auth", { method: "POST", body: JSON.stringify(body) });
      const data = await requestJson<ArenaSession>("/api/session");
      setSession(data);
      const current = await requestJson<{ match: MatchView | null }>("/api/matches");
      setActiveMatch(current.match);
      flash("Профиль подключён к арене");
    } catch (error) {
      flash(error instanceof Error ? error.message : "Авторизация не удалась");
    }
  }, [flash]);

  const openGame = (game: GameId) => {
    setSelectedGame(game);
    setMode("ranked");
    setTimeControl("5+0");
  };

  const startMatch = async () => {
    if (!selectedGame) return;
    if (!session) {
      flash("Откройте Mini App из Telegram для начала игры");
      return;
    }
    setBusy(true);
    try {
      const data = await requestJson<{ match: MatchView }>("/api/matches", {
        method: "POST", body: JSON.stringify({ game: selectedGame, mode, timeControl }),
      });
      setActiveMatch(data.match);
      setSelectedGame(null);
      setTab("arena");
      if (prefs.haptics) window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("medium");
      playSound();
    } catch (error) {
      flash(error instanceof Error ? error.message : "Не удалось создать партию");
    } finally {
      setBusy(false);
    }
  };

  const doMatchAction = async (action: Record<string, unknown>) => {
    if (!activeMatch || busy) return;
    setBusy(true);
    try {
      const data = await requestJson<{ match: MatchView }>(`/api/matches/${activeMatch.id}/action`, { method: "POST", body: JSON.stringify(action) });
      setActiveMatch(data.match);
      playSound(data.match.status === "finished" && data.match.winnerUserId === session?.user.id ? "win" : "move");
      if (prefs.haptics) window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
      if (data.match.status === "finished" && prefs.haptics) window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
    } catch (error) {
      flash(error instanceof Error ? error.message : "Ход не принят");
      playSound("error");
      if (prefs.haptics) window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("error");
    } finally {
      setBusy(false);
    }
  };

  const closeMatch = async () => {
    if (!activeMatch) return;
    if (activeMatch.status === "waiting") {
      try {
        await requestJson(`/api/matches?id=${activeMatch.id}`, { method: "DELETE" });
      } catch {
        // Even if queue cancellation failed, the user can leave the local match view.
      }
    }
    setActiveMatch(null);
    setTab("arena");
  };

  const shareInvite = async () => {
    if (!activeMatch?.inviteUrl) return;
    const shareData = { title: "Neon Arena", text: `Сыграем в ${activeMatch.gameLabel}?`, url: activeMatch.inviteUrl };
    try {
      if (navigator.share) await navigator.share(shareData);
      else {
        await navigator.clipboard.writeText(activeMatch.inviteUrl);
        flash("Ссылка на приглашение скопирована");
      }
    } catch {
      try {
        await navigator.clipboard.writeText(activeMatch.inviteUrl);
        flash("Ссылка на приглашение скопирована");
      } catch { flash(activeMatch.inviteUrl); }
    }
  };

  const savePreferences = useCallback((patch: Partial<ArenaPreferences>) => {
    setSession((current) => current ? { ...current, preferences: { ...current.preferences, ...patch } } : current);
    const merged = { ...prefs, ...patch };
    applyTheme(merged);
    if (!session) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      requestJson<{ preferences: ArenaPreferences }>("/api/preferences", { method: "PUT", body: JSON.stringify(merged) })
        .then((data) => setSession((current) => current ? { ...current, preferences: data.preferences } : current))
        .catch((error) => flash(error.message));
    }, 220);
  }, [applyTheme, flash, prefs, session]);

  const openHistoricalMatch = async (id: string) => {
    try {
      const data = await requestJson<{ match: MatchView }>(`/api/matches/${id}`);
      setActiveMatch(data.match);
    } catch (error) { flash(error instanceof Error ? error.message : "Партию не удалось загрузить"); }
  };

  const activeGame = activeMatch && GAME_CARDS.find((item) => item.id === activeMatch.game);
  const authenticated = !!session;
  const name = session ? displayName(session.user) : "Гость арены";
  const wonMatch = activeMatch?.winnerUserId === session?.user.id;

  return <div className={`app-shell ${prefs.animations ? "animations-on" : "animations-off"}`}>
    <div className="ambient ambient-one" /><div className="ambient ambient-two" />
    <header className="topbar">
      <button className="brand-lockup" onClick={() => { setTab("arena"); setActiveMatch(null); }} aria-label="Neon Arena, главная">
        <span className="brand-mark"><span>✦</span></span>
        <span className="brand-type"><b>NEON</b><strong>ARENA</strong></span>
      </button>
      <div className="topbar-center"><span className="online-indicator" /><span>2 418 <small>на арене</small></span><span className="topbar-divider" /><span className="season-tag">СЕЗОН 04</span></div>
      <div className="topbar-user">
        {authenticated ? <><div className="user-rank-mini"><span>♛</span>{session.ratings.find((rating) => rating.game === "chess")?.rating ?? 1000}</div><button className="profile-chip" onClick={() => setTab("profile")}><Avatar name={name} photo={session.user.photoUrl} size="small" /><span>{session.user.firstName}</span></button></> : <button className="sign-in-button" onClick={() => void signIn()}>{process.env.NEXT_PUBLIC_ENABLE_DEV_AUTH === "true" ? "Локальный вход" : "Telegram"}</button>}
      </div>
    </header>

    <main className="main-content">
      {activeMatch ? <section className="match-view">
        <div className="match-toolbar"><button className="back-button" onClick={() => void closeMatch()}><span>←</span> В АРЕНУ</button><div className="match-live-status"><i className={activeMatch.status === "active" ? "live-dot" : ""} />{activeMatch.status === "waiting" ? "ПОИСК СОПЕРНИКА" : activeMatch.status === "finished" ? "ПАРТИЯ ЗАВЕРШЕНА" : activeMatch.mode === "training" ? "ТРЕНИРОВКА" : "ИГРА ИДЁТ"}</div><span className="match-id">#{activeMatch.id.slice(0, 6).toUpperCase()}</span></div>
        {activeMatch.status === "waiting" ? <div className="waiting-panel">
          <div className="waiting-orbit"><span className="orbit-piece">{activeGame?.symbol || "✦"}</span><i /><i /><i /></div>
          <span className="eyebrow">АРЕНА · {activeMatch.gameLabel.toUpperCase()}</span>
          <h1>{activeMatch.mode === "friend" ? "Пригласи соперника" : "Ищем равного"}<span className="title-dot">.</span></h1>
          <p>{activeMatch.mode === "friend" ? "Отправь ссылку другу — как только он подключится, партия начнётся." : "Подбираем игрока рядом с твоим рейтингом. Диапазон поиска расширяется со временем."}</p>
          {activeMatch.mode === "friend" ? <button className="button-primary invite-button" onClick={() => void shareInvite()}><span>↗</span> ПОДЕЛИТЬСЯ ССЫЛКОЙ</button> : <div className="search-progress"><span /><span /><span /><span /><span /><small>Рейтинг {ratingFor(activeMatch.game)} · +60 очков каждые 10 секунд</small></div>}
          <button className="quiet-button" onClick={() => void closeMatch()}>Отменить поиск</button>
        </div> : <>
          <div className="match-player-row">
            <div className={`match-player self ${activeMatch.state?.kind === "chess" && ((activeMatch.state.fen.split(" ")[1] === "w") === (activeMatch.seat === 0)) ? "on-turn" : ""}`}>
              <Avatar name={name} photo={session?.user.photoUrl} /><div><small>ВЫ · {activeMatch.seat === 0 ? "1-Й ИГРОК" : "2-Й ИГРОК"}</small><strong>{name}</strong></div><span className="player-rating">{ratingFor(activeMatch.game)} <i>♛</i></span>
            </div>
            <div className="versus-pill">VS</div>
            <div className={`match-player opponent ${activeMatch.state?.kind === "chess" && ((activeMatch.state.fen.split(" ")[1] === "w") !== (activeMatch.seat === 0)) ? "on-turn" : ""}`}>
              <span className="player-rating">{activeMatch.mode === "training" ? "БОТ" : activeMatch.status === "finished" && !activeMatch.rated ? "ДРУГ" : "1000"} <i>♛</i></span><div><small>{activeMatch.mode === "training" ? "ТРЕНИРОВКА" : "СОПЕРНИК"}</small><strong>{displayName(activeMatch.opponent)}</strong></div><Avatar name={displayName(activeMatch.opponent)} photo={activeMatch.opponent?.photoUrl} />
            </div>
          </div>
          {activeMatch.status === "finished" && <div className={`result-banner ${wonMatch ? "result-win" : activeMatch.winnerUserId ? "result-loss" : "result-draw"}`}><span>{wonMatch ? "✦" : activeMatch.winnerUserId ? "◌" : "＝"}</span><div><strong>{wonMatch ? "ПОБЕДА" : activeMatch.winnerUserId ? "ПАРТИЯ ЗАВЕРШЕНА" : "НИЧЬЯ"}</strong><small>{activeMatch.resultReason || "Результат зафиксирован"}</small></div><button onClick={() => { setActiveMatch(null); setTab("arena"); }}>ЗАВЕРШИТЬ</button></div>}
          <div className="board-shell"><div className="board-head"><div><span className={`game-symbol-small ${activeGame?.color || "cyan"}`}>{activeGame?.symbol || "✦"}</span><div><strong>{activeMatch.gameLabel}</strong><small>{activeMatch.mode === "training" ? "Тренировка · без рейтинга" : activeMatch.game === "chess" ? `${activeMatch.state.timeControl || timeControl} · ${activeMatch.rated ? "Рейтинговая игра" : "Дружеская игра"}` : activeMatch.rated ? "Рейтинговая игра" : "Без изменения рейтинга"}</small></div></div>{activeMatch.state?.kind === "chess" && <div className="clock-pills">{activeMatch.state.clock.remaining.map((ms: number, index: number) => <span key={index} className={(activeMatch.state.fen.split(" ")[1] === (index === 0 ? "w" : "b") ? "clock-active" : "")}>{Math.floor(ms / 60000)}:{String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}</span>)}</div>}</div>
            <GameBoard match={activeMatch} busy={busy} onAction={(action) => void doMatchAction(action)} />
          </div>
          <div className="match-bottom-note"><span>🔒</span> Все ходы и результат проверяются сервером <i>·</i><span>{activeMatch.rated ? "♛ ELO учитывается" : "Тренировочный режим"}</span></div>
        </>}
      </section> : tab === "arena" ? <>
        <section className="hero-panel">
          <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dash" /> МЕСТО, ГДЕ РЕШАЕТ ХОД <span className="hero-online"><i /> LIVE</span></div><h1>Твой ход<span className="title-dot">.</span><br /><em>Твоя арена.</em></h1><p>Четыре классики. Один рейтинг.<br />Докажи, что здесь твоё место.</p><div className="hero-cta-row"><button className="button-primary" onClick={() => setSelectedGame("chess")}><Icon name="bolt" /> БЫСТРЫЙ МАТЧ <span>↗</span></button><button className="text-cta" onClick={() => document.querySelector("#games")?.scrollIntoView({ behavior: "smooth" })}>ВЫБРАТЬ ИГРУ <b>↓</b></button></div><div className="hero-footnote"><span className="avatar-stack"><i>♙</i><i>♟</i><i>♞</i></span><span>Ниже — твой следующий соперник</span></div></div>
          <div className="hero-art" aria-hidden="true"><div className="hero-grid" /><div className="orbit orbit-large" /><div className="orbit orbit-small" /><div className="hero-core"><span>♞</span></div><div className="art-label label-top">РЕШАЕТ</div><div className="art-label label-side">ТВОЙ ХОД</div><div className="art-star star-one">✦</div><div className="art-star star-two">✧</div><div className="hero-coordinate">E4 <span>·</span> F6 <span>·</span> G8</div></div>
          <div className="hero-corner">N<span>04</span></div>
        </section>

        <section className="stats-strip"><div className="stat-piece"><span className="stat-icon cyan">♛</span><div><small>ТВОЙ РЕЙТИНГ · ШАХМАТЫ</small><strong>{authenticated ? ratingFor("chess") : "—"}<i> ELO</i></strong></div><span className="stat-trend">↗</span></div><div className="stat-divider" /><div className="stat-piece"><span className="stat-icon pink">♟</span><div><small>ПОБЕД В СЕЗОНЕ</small><strong>{session?.ratings.reduce((total, row) => total + row.wins, 0) || 0}<i> матчей</i></strong></div></div><div className="stat-divider" /><div className="stat-piece stat-next"><span className="stat-icon green">✦</span><div><small>СЛЕДУЮЩИЙ РАНГ</small><strong>Ветеран <i>· 1 200</i></strong></div><div className="progress-mini"><i style={{ width: `${Math.max(0, Math.min(100, ((ratingFor("chess") - 1000) / 200) * 100))}%` }} /></div></div></section>

        <section className="games-section" id="games"><div className="section-heading"><div><span className="eyebrow">ВЫБЕРИ СВОЁ ОРУЖИЕ</span><h2>Игры на <em>арене</em></h2></div><span className="section-count">04 <i>ИГРЫ</i></span></div><div className="game-grid">{GAME_CARDS.map((game, index) => <button key={game.id} className={`game-card card-${game.color}`} onClick={() => openGame(game.id)}><span className="game-card-top"><span className={`game-icon ${game.color}`}>{game.symbol}</span><span className="players-online"><i />{game.players} <small>в игре</small></span></span><span className="game-tag">{game.accent}</span><strong className="game-title">{game.title}</strong><span className="game-description">{game.subtitle}</span><span className="game-card-bottom"><span><b>{ratingFor(game.id)}</b><small> ELO</small></span><span className="play-arrow">↗</span></span><span className="card-index">0{index + 1}</span></button>)}</div></section>

        <section className="challenge-banner"><div className="challenge-emblem">⚡</div><div><span className="eyebrow">ЛУЧШЕЕ ПРОТИВ ЛУЧШЕГО</span><strong>Позови друга на дуэль</strong><small>Отправь ссылку — и партия начнётся сразу.</small></div><button onClick={() => { openGame("chess"); setMode("friend"); }}>СОЗДАТЬ ПРИГЛАШЕНИЕ <span>↗</span></button></section>
      </> : tab === "leaderboard" ? <section className="content-page"><div className="section-heading"><div><span className="eyebrow">СЕЗОН 04 · ЛЕСТНИЦА АРЕНЫ</span><h2>Лучшие <em>игроки</em></h2></div><span className="season-pill">● LIVE</span></div><div className="game-tabs">{GAME_CARDS.map((game) => <button key={game.id} className={leaderGame === game.id ? "selected" : ""} onClick={() => setLeaderGame(game.id)}>{game.title}</button>)}</div><div className="leaderboard-card"><div className="table-header"><span>МЕСТО</span><span>ИГРОК</span><span>МАТЧИ</span><span>РЕЙТИНГ</span></div>{leaderboard.length ? leaderboard.map((row, index) => <div className={`leader-row ${row.userId === session?.user.id ? "current-player" : ""}`} key={row.userId}><span className={`place-number place-${index + 1}`}>{String(index + 1).padStart(2, "0")}</span><div className="leader-user"><Avatar name={row.name} photo={row.photoUrl} size="small" /><span><strong>{row.name}</strong><small>{row.username ? `@${row.username}` : row.gamesPlayed ? `${row.wins} побед · ${row.gamesPlayed} игр` : "Новый игрок"}</small></span></div><span className="leader-games">{row.gamesPlayed}</span><strong className="leader-rating">{row.rating}<small> ELO</small></strong></div>) : <div className="empty-state"><span>✦</span><strong>Таблица скоро оживёт</strong><small>Сыграй первую рейтинговую партию и забери место.</small></div>}</div><p className="page-footnote">Рейтинг обновляется после каждой рейтинговой партии. Тренировки не влияют на таблицу.</p></section> : tab === "history" ? <section className="content-page"><div className="section-heading"><div><span className="eyebrow">ТВОЙ ПУТЬ · ВСЕ ПАРТИИ</span><h2>История <em>игр</em></h2></div><span className="section-count">{history.length.toString().padStart(2, "0")} <i>ПАРТИЙ</i></span></div><div className="history-filter"><button className={historyFilter === "all" ? "selected" : ""} onClick={() => setHistoryFilter("all")}>Все</button>{GAME_CARDS.map((game) => <button key={game.id} className={historyFilter === game.id ? "selected" : ""} onClick={() => setHistoryFilter(game.id)}>{game.title}</button>)}</div><div className="history-list">{history.length ? history.map((item) => <button key={item.id} className="history-row" onClick={() => void openHistoricalMatch(item.id)}><span className={`history-game-icon ${GAME_CARDS.find((card) => card.id === item.game)?.color || "cyan"}`}>{GAME_CARDS.find((card) => card.id === item.game)?.symbol}</span><span className="history-game-meta"><strong>{GAME_SHORT[item.game]}</strong><small>{formatDate(item.createdAt)} · {item.mode === "training" ? "Тренировка" : item.mode === "friend" ? "С другом" : "Рейтинг"}</small></span><span className="history-opponent"><small>ПРОТИВ</small><strong>{displayName(item.opponent)}</strong></span><span className={`history-result ${item.outcome}`}>{item.outcome === "win" ? "ПОБЕДА" : item.outcome === "loss" ? "ПОРАЖЕНИЕ" : item.outcome === "draw" ? "НИЧЬЯ" : "В ИГРЕ"}</span><span className="history-chevron">↗</span></button>) : <div className="empty-state"><span>↻</span><strong>История пока пуста</strong><small>Твои партии появятся здесь после первого матча.</small><button className="text-cta" onClick={() => setTab("arena")}>ВЫБРАТЬ ИГРУ ↗</button></div>}</div></section> : <section className="content-page profile-page"><div className="section-heading"><div><span className="eyebrow">ТВОЙ ПРОФИЛЬ · NEON ID</span><h2>Игрок <em>арены</em></h2></div><span className="season-pill">СЕЗОН 04</span></div><div className="profile-hero-card"><div className="profile-main"><Avatar name={name} photo={session?.user.photoUrl} size="large" /><div><span className="eyebrow">{session?.user.username ? `@${session.user.username}` : authenticated ? "ПИЛОТ АРЕНЫ" : "ГОСТЕВОЙ ПРОФИЛЬ"}</span><h3>{name}</h3><p>{authenticated ? "На пути к следующему рангу" : "Войдите через Telegram, чтобы сохранять прогресс"}</p></div></div><div className="profile-rank"><small>РЕЙТИНГ · ШАХМАТЫ</small><strong>{authenticated ? ratingFor("chess") : "—"}<i> ELO</i></strong><span>♛ Ветеран I</span></div>{!authenticated && <button className="profile-auth-button" onClick={() => void signIn()}>ПОДКЛЮЧИТЬ ПРОФИЛЬ ↗</button>}</div><div className="profile-games-grid">{GAME_CARDS.map((game) => { const row = profileData?.games.find((entry) => entry.game === game.id); return <div className="profile-game-stat" key={game.id}><span className={`game-icon ${game.color}`}>{game.symbol}</span><span><small>{game.title}</small><strong>{row?.rating ?? ratingFor(game.id)} <i>ELO</i></strong><em>{row ? `${row.wins}П · ${row.draws}Н · ${row.losses}П` : "1000 · Стартовый рейтинг"}</em></span></div>; })}</div><div className="settings-section"><div className="settings-heading"><div><span className="eyebrow">СДЕЛАЙ АРЕНУ СВОЕЙ</span><h3>Внешний вид</h3></div><span className="saved-label"><i /> СИНХРОНИЗИРОВАНО</span></div><div className="setting-group"><label>ЦВЕТ ТЕМЫ</label><div className="theme-swatches">{[{ key: "cyan", color: "#5cecff", name: "Cyan" }, { key: "magenta", color: "#ff5ac8", name: "Magenta" }, { key: "lime", color: "#c1ff68", name: "Lime" }, { key: "gold", color: "#ffc95c", name: "Gold" }].map((theme) => <button key={theme.key} aria-label={`Тема ${theme.name}`} className={`theme-swatch ${prefs.theme === theme.key ? "selected" : ""}`} style={{ "--swatch": theme.color } as CSSProperties} onClick={() => savePreferences({ theme: theme.key })}><span />{theme.name}</button>)}<label className={`custom-swatch ${prefs.theme === "custom" ? "selected" : ""}`}><input type="color" value={prefs.customColor} onChange={(event) => savePreferences({ theme: "custom", customColor: event.target.value })} /><span>Свой</span></label></div></div><div className="setting-group glow-setting"><label htmlFor="glow">ЯРКОСТЬ СВЕЧЕНИЯ <b>{prefs.glow}%</b></label><input id="glow" type="range" min="0" max="100" value={prefs.glow} onChange={(event) => savePreferences({ glow: Number(event.target.value) })} /></div><div className="settings-columns"><div className="setting-group"><label htmlFor="board-skin">СКИН ДОСКИ</label><select id="board-skin" value={prefs.boardSkin} onChange={(event) => savePreferences({ boardSkin: event.target.value })}><option value="neon">Неон-стекло</option><option value="wood">Классическое дерево</option><option value="glass">Лёд и стекло</option></select></div><div className="setting-group"><label htmlFor="piece-skin">ФИГУРЫ</label><select id="piece-skin" value={prefs.pieceSkin} onChange={(event) => savePreferences({ pieceSkin: event.target.value })}><option value="classic">Классика</option><option value="minimal">Минимал</option><option value="cosmic">Космос</option></select></div><div className="setting-group"><label htmlFor="card-back">РУБАШКА КАРТ</label><select id="card-back" value={prefs.cardBack} onChange={(event) => savePreferences({ cardBack: event.target.value })}><option value="nebula">Туманность</option><option value="grid">Сетка</option><option value="comet">Комета</option></select></div><div className="setting-group"><label htmlFor="background">ФОН</label><select id="background" value={prefs.background} onChange={(event) => savePreferences({ background: event.target.value })}><option value="void">Пустота</option><option value="aurora">Северное сияние</option><option value="stars">Звёзды</option></select></div></div><div className="toggle-settings"><label><span><strong>Звуковые эффекты</strong><small>Клики и победные сигналы</small></span><input type="checkbox" checked={prefs.sound} onChange={(event) => savePreferences({ sound: event.target.checked })} /><i /></label><label><span><strong>Вибрация</strong><small>Тактильный отклик в Telegram</small></span><input type="checkbox" checked={prefs.haptics} onChange={(event) => savePreferences({ haptics: event.target.checked })} /><i /></label><label><span><strong>Плавные анимации</strong><small>Свечение и переходы интерфейса</small></span><input type="checkbox" checked={prefs.animations} onChange={(event) => savePreferences({ animations: event.target.checked })} /><i /></label></div></div></section>}
    </main>

    <nav className="bottom-nav" aria-label="Основная навигация">{([ ["arena", "Арена"], ["leaderboard", "Лидеры"], ["history", "История"], ["profile", "Профиль"] ] as Array<[Tab, string]>).map(([id, label]) => <button key={id} className={tab === id && !activeMatch ? "active" : ""} onClick={() => { setTab(id); if (activeMatch?.status === "finished") setActiveMatch(null); }}><Icon name={id === "leaderboard" ? "cup" : id === "history" ? "history" : id === "profile" ? "user" : "arena"} /><span>{label}</span></button>)}</nav>

    {selectedGame && <div className="modal-scrim" onClick={() => setSelectedGame(null)}><section className="game-modal" role="dialog" aria-modal="true" aria-label="Настройка матча" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setSelectedGame(null)} aria-label="Закрыть">×</button><span className={`game-icon modal-game-icon ${GAME_CARDS.find((game) => game.id === selectedGame)?.color || "cyan"}`}>{GAME_CARDS.find((game) => game.id === selectedGame)?.symbol}</span><span className="eyebrow">НЕОН · АРЕНА</span><h2>{GAME_SHORT[selectedGame]}<br /><em>готовы?</em></h2><p>Выбери формат — игра начнётся, когда сервер найдёт тебе соперника.</p><div className="mode-options"><button className={mode === "ranked" ? "selected" : ""} onClick={() => setMode("ranked")}><span className="mode-option-icon">♛</span><span><strong>Рейтинговая</strong><small>Подбор по ELO · рейтинг меняется</small></span><i>↗</i></button><button className={mode === "friend" ? "selected" : ""} onClick={() => setMode("friend")}><span className="mode-option-icon">↗</span><span><strong>С другом</strong><small>Создай приватную ссылку-приглашение</small></span><i>↗</i></button><button className={mode === "training" ? "selected" : ""} onClick={() => setMode("training")}><span className="mode-option-icon">✦</span><span><strong>Тренировка</strong><small>Сразись с ботом · без рейтинга</small></span><i>↗</i></button></div>{selectedGame === "chess" && <div className="time-control"><label>КОНТРОЛЬ ВРЕМЕНИ</label><div>{["3+2", "5+0", "10+0"].map((control) => <button key={control} className={timeControl === control ? "selected" : ""} onClick={() => setTimeControl(control)}>{control}<small>{control === "3+2" ? "БЛИЦ" : control === "5+0" ? "БЫСТРО" : "РАПИД"}</small></button>)}</div></div>}<button className="button-primary modal-start" disabled={busy} onClick={() => void startMatch()}>{busy ? <span className="button-loader" /> : <Icon name="bolt" />}{busy ? "ПОДГОТОВКА" : mode === "friend" ? "СОЗДАТЬ ПРИГЛАШЕНИЕ" : mode === "training" ? "НАЧАТЬ ТРЕНИРОВКУ" : "НАЙТИ СОПЕРНИКА"}<span>↗</span></button><small className="no-bets-note">Только спорт и честная игра. Без ставок и платных фишек.</small></section></div>}

    {notice && <div className="toast-message"><span>✦</span>{notice}</div>}
    {!authReady && <div className="boot-state"><span className="boot-mark">✦</span><span>ОТКРЫВАЕМ АРЕНУ</span></div>}
  </div>;
}
