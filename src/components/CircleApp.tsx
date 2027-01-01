"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  emptyStats,
  impactGFromMotion,
  looksLikeCrash,
  updateDriveStats,
  type DriveSample,
  type DriveStats,
} from "@/lib/drive-protect";
import { mpsToMph } from "@/lib/geo";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

const TOKEN_KEY = "circle-guard-token";
const DRIVE_KEY = "circle-guard-drive";

type Tab = "map" | "drive" | "alerts" | "circle" | "ai";

type Member = {
  id: string;
  name: string;
  role: string;
  sharingEnabled: boolean;
  bubbleMode: boolean;
  driving: boolean;
  battery: number | null;
  speedMps: number | null;
  lat: number | null;
  lng: number | null;
  approximate: boolean;
  lastSeen: string | null;
  self: boolean;
};

type Place = { id: string; name: string; lat: number; lng: number; radius_m: number };
type Alert = {
  id: string;
  member_id: string;
  display_name: string;
  kind: string;
  message: string;
  lat: number | null;
  lng: number | null;
  status: string;
  created_at: string;
};
type Drive = {
  id: string;
  member_id: string;
  display_name: string;
  started_at: string;
  ended_at: string | null;
  distance_m: number;
  max_speed_mps: number;
  hard_brakes: number;
  rapid_accels: number;
  speeding_events: number;
  phone_moves: number;
  crash_suspected: boolean;
};

type AppState = {
  me: { id: string; name: string; role: string; sharingEnabled: boolean; bubbleMode: boolean; driving: boolean };
  circle: { id: string; name: string; inviteCode: string };
  members: Member[];
  places: Place[];
  alerts: Alert[];
  drives: Drive[];
};

export default function CircleApp() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("map");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [circleName, setCircleName] = useState("Family");
  const [displayName, setDisplayName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [placeName, setPlaceName] = useState("Home");
  const [pickMode, setPickMode] = useState(false);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [history, setHistory] = useState<{ lat: number; lng: number }[]>([]);
  const [historyMember, setHistoryMember] = useState<string>("");
  const [protecting, setProtecting] = useState(false);
  const [driveId, setDriveId] = useState<string | null>(null);
  const [leaveAsk, setLeaveAsk] = useState(false);
  const [bubbleMode, setBubbleMode] = useState(false);
  const [stats, setStats] = useState<DriveStats>(emptyStats());
  const [crashOpen, setCrashOpen] = useState(false);
  const [crashLeft, setCrashLeft] = useState(45);
  const [demo, setDemo] = useState(false);
  const [aiKind, setAiKind] = useState("alert");
  const [copied, setCopied] = useState("");
  const [checkinNote, setCheckinNote] = useState("I'm here and OK");

  const lastSample = useRef<DriveSample | null>(null);
  const speedingSince = useRef<number | null>(null);
  const impactG = useRef(0);
  const statsRef = useRef(stats);
  const watchId = useRef<number | null>(null);
  const demoTimer = useRef<number | null>(null);
  const crashTimer = useRef<number | null>(null);
  statsRef.current = stats;

  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("content-type", "application/json");
      if (token) headers.set("authorization", `Bearer ${token}`);
      const response = await fetch(path, { ...init, headers });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Something went wrong.");
      return data;
    },
    [token],
  );

  const refresh = useCallback(async () => {
    if (!token) return;
    const next = (await api("/api/state")) as unknown as AppState;
    setState(next);
    setBubbleMode(next.me.bubbleMode);
  }, [api, token]);

  useEffect(() => {
    const saved = localStorage.getItem(TOKEN_KEY);
    if (saved) setToken(saved);
    const savedDrive = localStorage.getItem(DRIVE_KEY);
    if (savedDrive) {
      setDriveId(savedDrive);
      setProtecting(true);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!token) return;
    void refresh().catch((err: Error) => {
      setError(err.message);
      if (err.message.includes("Join or create")) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setState(null);
      }
    });
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [refresh, token]);

  const sendLocation = useCallback(
    async (coords: { lat: number; lng: number; accuracy?: number; speed?: number; heading?: number }) => {
      if (!token || !state?.me.sharingEnabled) return;
      const battery = await readBattery();
      await api("/api/location", {
        method: "POST",
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          accuracy: coords.accuracy ?? null,
          speed: coords.speed ?? null,
          heading: coords.heading ?? null,
          battery,
          driving: protecting,
        }),
      });
    },
    [api, protecting, state?.me.sharingEnabled, token],
  );

  const handleSample = useCallback(
    async (sample: DriveSample, accuracy?: number, heading?: number) => {
      await sendLocation({
        lat: sample.lat,
        lng: sample.lng,
        accuracy,
        speed: sample.speedMps,
        heading,
      }).catch(() => undefined);
      if (!protecting) {
        lastSample.current = sample;
        return;
      }
      const updated = updateDriveStats(statsRef.current, lastSample.current, sample, speedingSince.current);
      speedingSince.current = updated.speedingSince;
      if (looksLikeCrash({ previous: lastSample.current, sample, impactG: impactG.current })) {
        updated.stats.crashSuspected = true;
        setCrashOpen(true);
        setCrashLeft(45);
      }
      impactG.current = 0;
      setStats(updated.stats);
      lastSample.current = sample;
      if (driveId) {
        await api("/api/drives", {
          method: "PATCH",
          body: JSON.stringify({ id: driveId, ...updated.stats }),
        }).catch(() => undefined);
      }
    },
    [api, driveId, protecting, sendLocation],
  );

  useEffect(() => {
    if (!token || !state?.me.sharingEnabled) {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      return;
    }
    if (demo) return;
    if (!navigator.geolocation) {
      setError("This browser cannot share location. Use demo location to try the app.");
      return;
    }
    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const sample: DriveSample = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          speedMps: position.coords.speed && position.coords.speed > 0 ? position.coords.speed : 0,
          at: Date.now(),
        };
        void handleSample(sample, position.coords.accuracy, position.coords.heading ?? undefined);
      },
      () => setError("Location permission is needed to share with your circle."),
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 },
    );
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, [demo, handleSample, state?.me.sharingEnabled, token]);

  useEffect(() => {
    if (!protecting || !driveId) return;
    const timer = window.setInterval(() => {
      void api("/api/drives", {
        method: "PATCH",
        body: JSON.stringify({ id: driveId, ...statsRef.current }),
      }).catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [api, driveId, protecting]);

  useEffect(() => {
    if (!protecting) return;
    const onMotion = (event: DeviceMotionEvent) => {
      impactG.current = Math.max(impactG.current, impactGFromMotion(event));
      const rotation = event.rotationRate;
      const spin = Math.abs(rotation?.alpha ?? 0) + Math.abs(rotation?.beta ?? 0) + Math.abs(rotation?.gamma ?? 0);
      if (spin > 80 && mpsToMph(lastSample.current?.speedMps) > 15) {
        setStats((current) => ({ ...current, phoneMoves: current.phoneMoves + 1 }));
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [protecting]);

  useEffect(() => {
    if (!crashOpen) {
      if (crashTimer.current) window.clearInterval(crashTimer.current);
      return;
    }
    crashTimer.current = window.setInterval(() => {
      setCrashLeft((value) => {
        if (value <= 1) {
          window.clearInterval(crashTimer.current ?? undefined);
          void sendCrashAlert();
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => {
      if (crashTimer.current) window.clearInterval(crashTimer.current);
    };
    // sendCrashAlert uses current location; restarting the timer on every render would reset the countdown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crashOpen]);

  async function createCircle() {
    setBusy(true);
    setError("");
    try {
      const data = (await api("/api/circles", {
        method: "POST",
        body: JSON.stringify({ circleName, displayName }),
      })) as unknown as { token: string };
      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the circle.");
    } finally {
      setBusy(false);
    }
  }

  async function joinCircle() {
    setBusy(true);
    setError("");
    try {
      const data = (await api("/api/join", {
        method: "POST",
        body: JSON.stringify({ inviteCode, displayName, consent }),
      })) as unknown as { token: string };
      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join the circle.");
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(patch: Record<string, unknown>) {
    await api("/api/settings", { method: "POST", body: JSON.stringify(patch) });
    await refresh();
  }

  async function startProtect() {
    setError("");
    try {
      if (typeof DeviceMotionEvent !== "undefined" && "requestPermission" in DeviceMotionEvent) {
        const motion = DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> };
        await motion.requestPermission().catch(() => undefined);
      }
      if (!state?.me.sharingEnabled) await saveSettings({ sharingEnabled: true });
      const data = (await api("/api/drives", { method: "POST", body: "{}" })) as unknown as { id: string };
      setDriveId(data.id);
      localStorage.setItem(DRIVE_KEY, data.id);
      setStats(emptyStats());
      lastSample.current = null;
      speedingSince.current = null;
      setProtecting(true);
      setTab("drive");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start drive protection.");
    }
  }

  async function stopProtect() {
    if (driveId) {
      await api("/api/drives", {
        method: "PATCH",
        body: JSON.stringify({ id: driveId, ...statsRef.current, end: true }),
      }).catch(() => undefined);
    }
    setProtecting(false);
    setDriveId(null);
    localStorage.removeItem(DRIVE_KEY);
    await refresh();
  }

  async function sendCrashAlert() {
    setCrashOpen(false);
    const sample = lastSample.current;
    await api("/api/alerts", {
      method: "POST",
      body: JSON.stringify({ kind: "crash", lat: sample?.lat, lng: sample?.lng }),
    }).catch(() => undefined);
    await refresh();
    setTab("alerts");
  }

  async function confirmOk() {
    setCrashOpen(false);
    const sample = lastSample.current;
    await api("/api/alerts", {
      method: "POST",
      body: JSON.stringify({ kind: "ok", lat: sample?.lat, lng: sample?.lng }),
    }).catch(() => undefined);
    await refresh();
  }

  async function sendAlert(kind: "sos" | "checkin") {
    const sample = lastSample.current;
    await api("/api/alerts", {
      method: "POST",
      body: JSON.stringify({
        kind,
        lat: sample?.lat,
        lng: sample?.lng,
        note: kind === "checkin" ? checkinNote : "",
      }),
    });
    await refresh();
    setTab("alerts");
  }

  function startDemoDrive() {
    setDemo(true);
    setError("");
    void saveSettings({ sharingEnabled: true }).catch(() => undefined);
    let step = 0;
    const path = [
      { lat: 34.7304, lng: -86.5861, speed: 0 },
      { lat: 34.732, lng: -86.58, speed: 14 },
      { lat: 34.735, lng: -86.57, speed: 18 },
      { lat: 34.74, lng: -86.56, speed: 20 },
      { lat: 34.7402, lng: -86.559, speed: 16 },
    ];
    if (demoTimer.current) window.clearInterval(demoTimer.current);
    demoTimer.current = window.setInterval(() => {
      const point = path[Math.min(step, path.length - 1)];
        void handleSample({ lat: point.lat, lng: point.lng, speedMps: point.speed, at: Date.now() }, 12).then(() => refresh());
      step += 1;
      if (step >= path.length && demoTimer.current) {
        window.clearInterval(demoTimer.current);
        demoTimer.current = null;
      }
    }, 1200);
  }

  async function loadHistory(memberId: string) {
    setHistoryMember(memberId);
    const data = (await api(`/api/history?memberId=${encodeURIComponent(memberId)}`)) as unknown as {
      points: { lat: number; lng: number }[];
    };
    setHistory(data.points.slice().reverse());
    setTab("map");
  }

  const prompt = useMemo(() => buildPrompt(aiKind, state, stats, protecting), [aiKind, protecting, state, stats]);

  async function copyPrompt(target: "claude" | "grok") {
    await navigator.clipboard.writeText(prompt);
    setCopied(target);
    window.setTimeout(() => setCopied(""), 2000);
  }

  if (!ready) return <main className="shell">Loading Fam Alert…</main>;

  if (!token || !state) {
    return (
      <main className="shell welcome">
        <p className="eyebrow">Free family safety</p>
        <h1>Fam Alert</h1>
        <p className="lede">
          A free circle for live location, place alerts, SOS, and Protect this drive crash checks. No paid plan.
          Use free Claude or Grok to read alerts and plan the next step.
        </p>
        <div className="notice">
          This is a helper, not emergency dispatch. If someone is hurt, call local emergency services first.
          Crash checks in a browser are best-effort and work best with the page open. Only add people who agree
          to share.
        </div>
        {error ? <p className="error">{error}</p> : null}
        <section className="card">
          <h2>Create a circle</h2>
          <label>
            Circle name
            <input value={circleName} onChange={(event) => setCircleName(event.target.value)} />
          </label>
          <label>
            Your name
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Alex" />
          </label>
          <button disabled={busy} onClick={() => void createCircle()}>
            Create circle
          </button>
        </section>
        <section className="card">
          <h2>Join a circle</h2>
          <label>
            Invite code
            <input value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} />
          </label>
          <label>
            Your name
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Alex" />
          </label>
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            I agree to join this circle and choose whether to share my location.
          </label>
          <button disabled={busy} onClick={() => void joinCircle()}>
            Join circle
          </button>
        </section>
      </main>
    );
  }

  const openAlerts = state.alerts.filter((alert) => alert.status === "open");

  return (
    <main className="shell app">
      <header className="top">
        <div>
          <p className="eyebrow">{state.circle.name}</p>
          <h1>Fam Alert</h1>
        </div>
        <button className="sos" onClick={() => void sendAlert("sos")}>
          SOS
        </button>
      </header>
      {error ? <p className="error">{error}</p> : null}
      {openAlerts[0] ? (
        <button className="banner" onClick={() => setTab("alerts")}>
          {openAlerts[0].message}
        </button>
      ) : null}

      {tab === "map" ? (
        <section className="panel">
          <MapView
            members={state.members}
            places={state.places}
            history={history}
            pickMode={pickMode}
            onPick={(lat, lng) => {
              setPicked({ lat, lng });
              setPickMode(false);
              setTab("circle");
            }}
          />
          {pickMode ? <p className="pick-banner">Tap the map to choose this place.</p> : null}
          <div className="row">
            <button onClick={() => void saveSettings({ sharingEnabled: !state.me.sharingEnabled })}>
              {state.me.sharingEnabled ? "Pause sharing" : "Share my location"}
            </button>
            <button className="ghost" onClick={() => startDemoDrive()}>
              Demo drive
            </button>
          </div>
          <p className="hint">
            Sharing works while this page is open. Add Fam Alert to your home screen and keep it open during a
            drive. History stays 30 days, free.
          </p>
          <ul className="list">
            {state.members.map((member) => (
              <li key={member.id}>
                <strong>{member.name}</strong>
                <span>
                  {member.sharingEnabled ? "Sharing" : "Paused"}
                  {member.driving ? " · Driving" : ""}
                  {member.battery != null ? ` · ${member.battery}%` : ""}
                  {member.speedMps != null ? ` · ${Math.round(mpsToMph(member.speedMps))} mph` : ""}
                </span>
                <button className="ghost" onClick={() => void loadHistory(member.id)}>
                  History
                </button>
              </li>
            ))}
          </ul>
          {historyMember ? <p className="hint">Showing 30-day history on the map.</p> : null}
        </section>
      ) : null}

      {tab === "drive" ? (
        <section className="panel card">
          <h2>Protect this drive</h2>
          <p>
            Start this before you drive. Fam Alert watches speed and motion. If it thinks there was a crash
            above about 25 mph, it asks if you are OK. If you do not answer, your circle gets your location.
          </p>
          <div className="stats">
            <div>
              <b>{(stats.distanceM / 1609).toFixed(1)}</b>
              <span>miles</span>
            </div>
            <div>
              <b>{Math.round(mpsToMph(stats.maxSpeedMps))}</b>
              <span>top mph</span>
            </div>
            <div>
              <b>{stats.hardBrakes}</b>
              <span>hard brakes</span>
            </div>
            <div>
              <b>{stats.rapidAccels}</b>
              <span>rapid accel</span>
            </div>
            <div>
              <b>{stats.speedingEvents}</b>
              <span>80+ mph</span>
            </div>
            <div>
              <b>{stats.phoneMoves}</b>
              <span>phone moves</span>
            </div>
          </div>
          {protecting ? (
            <button className="danger" onClick={() => void stopProtect()}>
              End protected drive
            </button>
          ) : (
            <button onClick={() => void startProtect()}>Start Protect this drive</button>
          )}
          <button
            className="ghost"
            onClick={() => {
              setCrashOpen(true);
              setCrashLeft(45);
            }}
          >
            Test crash check
          </button>
          <h3>Recent drives</h3>
          <ul className="list">
            {state.drives.map((drive) => (
              <li key={drive.id}>
                <strong>{drive.display_name}</strong>
                <span>
                  {(drive.distance_m / 1609).toFixed(1)} mi · {Math.round(mpsToMph(drive.max_speed_mps))} mph ·{" "}
                  {drive.hard_brakes} hard brakes
                  {drive.crash_suspected ? " · crash check" : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === "alerts" ? (
        <section className="panel card">
          <h2>Alerts</h2>
          <label>
            Check-in note
            <input value={checkinNote} onChange={(event) => setCheckinNote(event.target.value)} />
          </label>
          <button onClick={() => void sendAlert("checkin")}>Send check-in</button>
          <ul className="list">
            {state.alerts.map((alert) => (
              <li key={alert.id}>
                <strong>{alert.kind.toUpperCase()}</strong>
                <span>{alert.message}</span>
                {alert.lat != null && alert.lng != null ? (
                  <a href={`https://maps.google.com/?q=${alert.lat},${alert.lng}`} target="_blank" rel="noreferrer">
                    Open location
                  </a>
                ) : null}
                {alert.status === "open" ? (
                  <button className="ghost" onClick={() => void api("/api/alerts/ack", { method: "POST", body: JSON.stringify({ id: alert.id }) }).then(refresh)}>
                    Mark handled
                  </button>
                ) : (
                  <span className="handled">Handled</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === "circle" ? (
        <section className="panel card">
          <h2>Circle</h2>
          <p>
            Invite code: <b className="code">{state.circle.inviteCode}</b>
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={bubbleMode}
              onChange={(event) => {
                const next = event.target.checked;
                setBubbleMode(next);
                void saveSettings({ bubbleMode: next }).catch(() => setBubbleMode(!next));
              }}
            />
            Share an approximate area instead of a precise pin
          </label>
          <h3>Places</h3>
          <p className="hint">Free place alerts, up to 20. Tap the map, then save.</p>
          <label>
            Place name
            <input value={placeName} onChange={(event) => setPlaceName(event.target.value)} />
          </label>
          <div className="row">
            <button className="ghost" onClick={() => { setPickMode(true); setTab("map"); }}>
              Pick on map
            </button>
            <button
              disabled={!picked}
              onClick={() =>
                void api("/api/places", {
                  method: "POST",
                  body: JSON.stringify({ name: placeName, lat: picked?.lat, lng: picked?.lng, radiusM: 150 }),
                }).then(() => {
                  setPicked(null);
                  setPlaceName("Home");
                  return refresh();
                })
              }
            >
              Save place
            </button>
          </div>
          {picked ? (
            <p className="hint">
              Picked {picked.lat.toFixed(4)}, {picked.lng.toFixed(4)}
            </p>
          ) : null}
          <ul className="list">
            {state.places.map((place) => (
              <li key={place.id}>
                <strong>{place.name}</strong>
                <button
                  className="ghost"
                  onClick={() => void api(`/api/places?id=${place.id}`, { method: "DELETE" }).then(refresh)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          {leaveAsk ? (
            <div className="notice">
              <p>Leave this circle and delete your location history, alerts, and drives from it?</p>
              <div className="row">
                <button className="ghost" onClick={() => setLeaveAsk(false)}>
                  Stay
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    void api("/api/leave", { method: "POST", body: "{}" }).then(() => {
                      localStorage.removeItem(TOKEN_KEY);
                      localStorage.removeItem(DRIVE_KEY);
                      setToken(null);
                      setState(null);
                    })
                  }
                >
                  Yes, leave
                </button>
              </div>
            </div>
          ) : (
            <button className="danger" onClick={() => setLeaveAsk(true)}>
              Leave circle and delete my data
            </button>
          )}
        </section>
      ) : null}

      {tab === "ai" ? (
        <section className="panel card">
          <h2>Ask Claude or Grok</h2>
          <p>
            Fam Alert does not need a paid AI key. Copy a prompt, then paste it into free Claude or free Grok.
            Do not paste anyone’s live location into a public chat unless you mean to share it.
          </p>
          <label>
            What do you need?
            <select value={aiKind} onChange={(event) => setAiKind(event.target.value)}>
              <option value="alert">Explain the latest alert</option>
              <option value="drive">Review this drive</option>
              <option value="setup">Help me set up the circle</option>
              <option value="crash">What to do after a crash check</option>
              <option value="message">Draft a family check-in</option>
            </select>
          </label>
          <textarea readOnly value={prompt} rows={12} />
          <div className="row">
            <button onClick={() => void copyPrompt("claude")}>{copied === "claude" ? "Copied" : "Copy for Claude"}</button>
            <button onClick={() => void copyPrompt("grok")}>{copied === "grok" ? "Copied" : "Copy for Grok"}</button>
          </div>
          <div className="row">
            <a className="button ghost" href="https://claude.ai/new" target="_blank" rel="noreferrer">
              Open Claude
            </a>
            <a className="button ghost" href="https://grok.com" target="_blank" rel="noreferrer">
              Open Grok
            </a>
          </div>
        </section>
      ) : null}

      <nav className="tabs">
        {(
          [
            ["map", "Map"],
            ["drive", "Drive"],
            ["alerts", "Alerts"],
            ["circle", "Circle"],
            ["ai", "AI"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {crashOpen ? (
        <div className="crash">
          <h2>Are you OK?</h2>
          <p>Fam Alert thinks there may have been a crash. Your circle will be alerted in {crashLeft}s if you do not answer.</p>
          <button onClick={() => void confirmOk()}>I’m OK</button>
          <button className="danger" onClick={() => void sendCrashAlert()}>
            Need help
          </button>
        </div>
      ) : null}
    </main>
  );
}

async function readBattery(): Promise<number | null> {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number }> };
  if (!nav.getBattery) return null;
  try {
    const battery = await nav.getBattery();
    return Math.round(battery.level * 100);
  } catch {
    return null;
  }
}

function buildPrompt(kind: string, state: AppState | null, stats: DriveStats, protecting: boolean) {
  if (!state) return "";
  const latest = state.alerts[0];
  const members = state.members
    .map((member) => `${member.name}: ${member.sharingEnabled ? "sharing" : "paused"}${member.driving ? ", driving" : ""}`)
    .join("; ");
  const header =
    "You are helping a family use Fam Alert, a free safety app. Do not claim you can dispatch emergency services. If anyone may be hurt, tell them to call local emergency services first. Be calm, brief, and practical.";
  if (kind === "setup") {
    return `${header}\n\nHelp me set up Fam Alert for ${state.circle.name}. Invite code: ${state.circle.inviteCode}. Members: ${members}. Give a short checklist: consent, location permission, places like home and school, SOS, and Protect this drive.`;
  }
  if (kind === "drive") {
    return `${header}\n\nReview this drive. Protecting now: ${protecting ? "yes" : "no"}. Miles: ${(stats.distanceM / 1609).toFixed(1)}. Top speed mph: ${Math.round(mpsToMph(stats.maxSpeedMps))}. Hard brakes: ${stats.hardBrakes}. Rapid acceleration: ${stats.rapidAccels}. 80+ mph events: ${stats.speedingEvents}. Phone moves: ${stats.phoneMoves}. Crash suspected: ${stats.crashSuspected ? "yes" : "no"}. Explain what these numbers mean and what to talk about with the driver.`;
  }
  if (kind === "crash") {
    return `${header}\n\nA crash check just happened in Fam Alert. Latest alert: ${latest ? latest.message : "none yet"}. Give the driver and the family a short list of what to do in the next few minutes. Remind them this app cannot call emergency services.`;
  }
  if (kind === "message") {
    return `${header}\n\nDraft a short check-in I can send my circle. Members: ${members}. Latest alert: ${latest ? latest.message : "none"}. Keep it kind and specific.`;
  }
  return `${header}\n\nExplain this Fam Alert alert in plain language and say what the family should do next. Alert: ${latest ? `${latest.kind}: ${latest.message}` : "No alerts yet."} Members: ${members}.`;
}
