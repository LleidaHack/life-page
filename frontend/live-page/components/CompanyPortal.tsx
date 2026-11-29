"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import CompanyLogo from "./CompanyLogo";
import Markdown from "./Markdown";
import ImageViewer from "./ImageViewer";
import "./live-theme.css";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { liveApi, resolveEventId } from "@/lib/liveEvent";
import { remainingSeconds, formatRemaining } from "@/lib/companyTimer.mjs";
import "./company-portal.css";

type Note = {
  text: string;
  score: number | null;
  favorite: boolean;
  version: number;
  updated_at: string | null;
};
type Project = {
  id: number;
  title: string;
  team: string;
  description: string;
  ribo_prize?: boolean;
  materials?: {
    try_links?: string[];
    gallery?: string[];
    technologies?: string;
  };
  repository_url: string | null;
  demo_url: string | null;
  members: string[];
  url: string | null;
  challenge: string | null;
  note: Note;
};
type Snapshot = {
  mode: "waiting" | "demo" | "real";
  company: string;
  server_time: string;
  duration_seconds: number;
  rooms: string[];
  room_labels: Record<string, string>;
  finalized_at: string | null;
  ribo_candidate_id?: number | null;
  can_nominate_ribo?: boolean;
  projects: Project[];
  presentations: {
    id: number;
    group_id: number;
    room: string;
    state: string;
    version: number;
    duration_seconds: number;
    started_at: string | null;
    scheduled_at: string | null;
  }[];
};
type TimerAction = "start" | "extend" | "finish";
type PendingControl = {
  eventId: string;
  presentationId: number;
  action: TimerAction;
  version: number;
  operation_id: string;
};
type ControlResult = {
  id: number;
  state: string;
  version: number;
  started_at: string | null;
  duration_seconds: number;
  next_team: string | null;
};

class PortalError extends Error {
  constructor(
    public status: number,
    public detail: unknown,
  ) {
    super(
      typeof detail === "string"
        ? (
            {
              "Company evaluation is finalized; contact the organization":
                "La valoració està tancada. Contacta amb l’organització per reobrir-la.",
              "Presentation changed; refresh first":
                "Un altre dispositiu ha modificat la presentació. Revisa l’estat actual abans de continuar.",
              "Scan the team into the room before controlling its presentation":
                "L’organització ha d’escanejar l’equip abans d’iniciar la presentació.",
              "Presentation timer is already running":
                "El cronòmetre ja està en marxa.",
              "Start the presentation timer first":
                "Inicia primer el cronòmetre.",
              "Judging is not open or room is paused":
                "Les presentacions no estan obertes o la sala està en pausa.",
              "That team already presented to the Josep Maria Ribó jury":
                "L’equip candidat ja ha fet la demo al jurat Ribó; no es pot canviar.",
              "Team is not entered in the Josep Maria Ribó prize":
                "Aquest equip no opta al premi Josep Maria Ribó.",
              "Only a team that has not entered can be absent":
                "Aquest equip ja ha entrat a la sala.",
              "Invalid company credentials":
                "Correu o contrasenya incorrectes.",
              "Company session expired":
                "La sessió ha caducat. Copia les notes pendents i torna a entrar.",
              "Company has no access to this event":
                "Ja no tens accés a aquest esdeveniment. Contacta amb l’organització.",
              "Invitation expired or already used":
                "La invitació ha caducat o ja s’ha utilitzat. Demana’n una de nova.",
              "Company selection changed; refresh first":
                "Un altre dispositiu ha canviat la proposta. Actualitza la pàgina abans de tornar a triar.",
            } as Record<string, string>
          )[detail] ||
            "No s’ha pogut completar l’operació. Revisa les dades i torna-ho a provar."
        : Array.isArray(detail) &&
            detail.some((d) => d?.loc?.includes?.("password"))
          ? "La contrasenya ha de tenir almenys 8 caràcters, una majúscula, una minúscula i un número."
          : "No s’ha pogut desar. Revisa la connexió i torna-ho a provar.",
    );
  }
}
async function api<T>(
  path: string,
  token: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${liveApi}/v1/company-portal${path}`, {
    method,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok) throw new PortalError(response.status, result.detail);
  return result;
}
const safeUrl = (value: string | null) => {
  try {
    return value && ["http:", "https:"].includes(new URL(value).protocol)
      ? value
      : null;
  } catch {
    return null;
  }
};

function Notes({
  project,
  token,
  eventId,
  onDirty,
  onSaved,
  locked,
  demo = false,
}: {
  demo?: boolean;
  project: Project;
  token: string;
  eventId: string;
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
  locked: boolean;
}) {
  const [draft, setDraft] = useState(project.note),
    [saved, setSaved] = useState(project.note);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState<Note | null>(null);
  const dirty =
    draft.text !== saved.text ||
    draft.score !== saved.score ||
    draft.favorite !== saved.favorite;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!dirty && project.note.version > saved.version) {
      setDraft(project.note);
      setSaved(project.note);
    }
  }, [project.note, dirty, saved.version]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(version = saved.version) {
    setBusy(true);
    setError("");
    try {
      const result = demo
        ? {
            ...draft,
            version: version + 1,
            updated_at: new Date().toISOString(),
          }
        : await api<Note>(
            `/events/${eventId}/notes/${project.id}`,
            token,
            "PUT",
            {
              text: draft.text,
              score: draft.score,
              favorite: draft.favorite,
              version,
            },
          );
      setDraft(result);
      setSaved(result);
      setConflict(null);
      onSaved();
    } catch (e) {
      if (e instanceof PortalError && e.status === 409)
        setConflict((e.detail as { current: Note }).current);
      else
        setError(
          e instanceof Error ? e.message : "No s’han pogut desar les notes.",
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="company-card">
      <h2>Notes compartides de l’empresa</h2>
      <p>Les veuen tots els dispositius que utilitzen aquest compte.</p>
      <label>
        Notes
        <textarea
          maxLength={10000}
          disabled={busy || locked}
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        />
      </label>
      <label>
        Puntuació (opcional, de 0 a 10)
        <Input
          type="number"
          step={1}
          disabled={busy || locked}
          min={0}
          max={10}
          value={draft.score ?? ""}
          onChange={(e) =>
            setDraft({
              ...draft,
              score: e.target.value === "" ? null : Number(e.target.value),
            })
          }
        />
      </label>
      <label>
        <input
          type="checkbox"
          disabled={busy || locked}
          checked={draft.favorite}
          onChange={(e) => setDraft({ ...draft, favorite: e.target.checked })}
        />{" "}
        Favorit
      </label>
      {error && <p role="alert">{error} El text continua aquí.</p>}
      {conflict && (
        <div role="alert" className="company-conflict">
          <h3>Un altre dispositiu ha modificat aquestes notes</h3>
          <p className="company-description">{conflict.text || "Sense text"}</p>
          <p>
            Puntuació: {conflict.score ?? "—"} ·{" "}
            {conflict.favorite ? "Favorit" : "No favorit"}
          </p>
          <Button
            disabled={busy || locked}
            onClick={() => {
              if (
                confirm(
                  "Descartar el teu esborrany i carregar la versió desada?",
                )
              ) {
                setDraft(conflict);
                setSaved(conflict);
                setConflict(null);
              }
            }}
          >
            Carregar notes desades
          </Button>
          <Button
            disabled={busy || locked}
            onClick={() => {
              if (confirm("Substituir les notes desades per la teva versió?"))
                void save(conflict.version);
            }}
          >
            Desar la meva versió
          </Button>
        </div>
      )}
      <Button
        disabled={!dirty || busy || locked || !!conflict}
        onClick={() => void save()}
      >
        {busy ? "Desant…" : "Desar notes"}
      </Button>
      <span role="status">{dirty ? " Canvis pendents" : " Notes desades"}</span>
    </section>
  );
}

const demoProject: Project = {
  id: -1,
  ribo_prize: true,
  title: "Gota a gota",
  team: "Equip Riu",
  members: ["Mar", "Nil", "Ona"],
  challenge: "Repte de l’aigua",
  description:
    "Un mapa interactiu que ajuda els equips de manteniment a detectar fuites d’aigua als jardins de Lleida.",
  url: null,
  demo_url: null,
  repository_url: null,
  note: {
    text: "",
    score: null,
    favorite: false,
    version: 0,
    updated_at: null,
  },
};

function PortalDemo({
  clock,
  view,
  onOpen,
}: {
  clock: number;
  view: string;
  onOpen: () => void;
}) {
  const [deadline, setDeadline] = useState(() => Date.now() + 300000);
  const [stage, setStage] = useState<"waiting" | "ready" | "running" | "done">(
    "running",
  );
  const [attempt, setAttempt] = useState(0);
  return (
    <section aria-label="Demostració del portal">
      <p className="company-eyebrow">Demostració · Projecte fictici</p>
      {view === "projects" && (
        <>
          <h1>Projectes</h1>
          <article className="company-card">
            <h2>{demoProject.title}</h2>
            {demoProject.ribo_prize && (
              <strong>Opta al premi Josep Maria Ribó</strong>
            )}
            <p>
              {demoProject.team} · {demoProject.challenge}
            </p>
            <Button onClick={onOpen}>Veure i anotar</Button>
          </article>
        </>
      )}
      <div hidden={view !== "now"}>
        {stage === "waiting" || stage === "done" ? (
          <section className="company-card">
            <h2>
              {stage === "done"
                ? "Presentació finalitzada"
                : "Equip a la sala d’espera"}
            </h2>
            <p>
              {demoProject.team} · {demoProject.title}
            </p>
            <Button
              onClick={() => {
                setStage("ready");
                setAttempt(attempt + 1);
              }}
            >
              Simular l’escaneig del QR de la Mar
            </Button>
          </section>
        ) : (
          <>
            <div className="company-review">
              <article className="company-card">
                <span>{demoProject.challenge}</span>
                <h1>{demoProject.title}</h1>
                {demoProject.ribo_prize && (
                  <strong>Opta al premi Josep Maria Ribó</strong>
                )}
                <p>
                  {demoProject.team} · {demoProject.members.join(", ")}
                </p>
                <p className="company-description">{demoProject.description}</p>
              </article>
              <div className="company-review-tools">
                <section
                  className="company-timer"
                  aria-label="Temps de presentació"
                >
                  <span>
                    {stage === "ready"
                      ? "Equip a la sala · pendent d’iniciar"
                      : "Presentació en curs"}
                  </span>
                  <strong role="timer">
                    {stage === "ready"
                      ? "05:00"
                      : formatRemaining(Math.ceil((deadline - clock) / 1000))}
                  </strong>
                  <div className="company-timer-actions">
                    {stage === "ready" ? (
                      <Button
                        onClick={() => {
                          setDeadline(Date.now() + 300000);
                          setStage("running");
                        }}
                      >
                        Iniciar 5 minuts
                      </Button>
                    ) : (
                      <Button onClick={() => setDeadline((end) => end + 60000)}>
                        +1 minut
                      </Button>
                    )}
                    <Button onClick={() => setStage("done")}>
                      Finalitzar presentació
                    </Button>
                  </div>
                </section>
                <Notes
                  key={attempt}
                  demo
                  project={demoProject}
                  locked={false}
                  eventId=""
                  token=""
                  onDirty={ignoreDemoChange}
                  onSaved={ignoreDemoChange}
                />
              </div>
            </div>
            <Button onClick={() => setStage("waiting")}>
              Provar l’arribada d’un equip
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

function ignoreDemoChange() {}

export default function CompanyPortal() {
  const [token, setToken] = useState(""),
    [ready, setReady] = useState(false),
    [invite, setInvite] = useState("");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<{ id: number; name: string }[]>([]),
    [eventId, setEventId] = useState(""),
    [loadingEvent, setLoadingEvent] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null),
    [view, setView] = useState("now"),
    [selected, setSelected] = useState<number | null>(null),
    [query, setQuery] = useState(""),
    [onlyFavorites, setOnlyFavorites] = useState(false),
    [viewer, setViewer] = useState<number | null>(null);
  const [pendingControl, setPendingControl] = useState<PendingControl | null>(
    null,
  );
  const [controlling, setControlling] = useState(false);
  const [controlError, setControlError] = useState("");
  const previousCurrent = useRef<number | null>(null);
  const dirty = useRef(false),
    onDirty = useCallback((value: boolean) => {
      dirty.current = value;
    }, []);
  const [clock, setClock] = useState(Date.now()),
    offset = useRef(0);
  useEffect(() => {
    const setup =
      new URLSearchParams(location.hash.slice(1)).get("invite") || "";
    setInvite(setup);
    if (setup) history.replaceState(null, "", location.pathname);
    setToken(
      setup ? "" : sessionStorage.getItem("company-portal-session") || "",
    );
    setReady(true);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoadingEvent(true);
    Promise.all([
      resolveEventId(),
      api<{ id: number; name: string }[]>("/events", token),
    ])
      .then(([currentId, rows]) => {
        if (active) {
          const currentEvent = rows.find(
            (event) => String(event.id) === currentId,
          );
          setEvents(currentEvent ? [currentEvent] : []);
          setEventId(currentEvent ? currentId : "");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoadingEvent(false);
      });
    return () => {
      active = false;
    };
  }, [token]);
  const load = useCallback(async () => {
    if (!token || !eventId) return;
    const next = await api<Snapshot>(`/events/${eventId}`, token);
    offset.current = new Date(next.server_time).getTime() - Date.now();
    setData(next);
    setError("");
  }, [token, eventId]);
  useEffect(() => {
    if (!token || !eventId) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (!document.hidden) {
          const next = await api<Snapshot>(`/events/${eventId}`, token);
          if (active) {
            offset.current = new Date(next.server_time).getTime() - Date.now();
            setData(next);
            setError("");
          }
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Sense connexió");
      } finally {
        if (active) timer = setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, eventId]);
  function navigate(action: () => void) {
    if (
      dirty.current &&
      !confirm("Hi ha notes sense desar. Vols descartar-les?")
    )
      return;
    dirty.current = false;
    action();
  }
  const activeRoom = data?.rooms[0] || "";
  const current = data?.presentations.find(
    (p) => p.room === activeRoom && p.state === "presenting",
  );
  const project = data?.projects.find((p) => p.id === selected);
  useEffect(() => setViewer(null), [selected, view]);
  useEffect(() => {
    const next = current?.group_id ?? null;
    if (
      !dirty.current &&
      (selected === null || selected === previousCurrent.current)
    ) {
      setSelected(next);
    }
    previousCurrent.current = next;
  }, [selected, current?.group_id]);
  const remaining = remainingSeconds(
    current?.started_at,
    clock,
    offset.current,
    current?.duration_seconds || 300,
  );
  async function controlPresentation(action: TimerAction) {
    if (controlling) return;
    if (action === "finish" && dirty.current) {
      setControlError(
        "Desa les notes pendents abans de finalitzar la presentació.",
      );
      return;
    }
    if (!pendingControl && (!current || !eventId)) return;
    if (
      !pendingControl &&
      action === "finish" &&
      !confirm("Finalitzar la presentació i deixar pas al següent equip?")
    )
      return;
    const operation = pendingControl || {
      eventId,
      presentationId: current!.id,
      action,
      version: current!.version,
      operation_id: crypto.randomUUID(),
    };
    setPendingControl(operation);
    setControlling(true);
    setControlError("");
    try {
      const result = await api<ControlResult>(
        `/events/${operation.eventId}/presentations/${operation.presentationId}/action`,
        token,
        "POST",
        {
          action: operation.action,
          version: operation.version,
          operation_id: operation.operation_id,
        },
      );
      setPendingControl(null);
      setData((previous) =>
        previous
          ? {
              ...previous,
              presentations: previous.presentations.map((p) =>
                p.id === result.id ? { ...p, ...result } : p,
              ),
            }
          : previous,
      );
      if (operation.action === "finish") setSelected(null);
      void load().catch(() =>
        setControlError(
          "Operació desada. No s’ha pogut actualitzar la cua; es tornarà a consultar automàticament.",
        ),
      );
    } catch (e) {
      if (
        e instanceof PortalError &&
        [400, 401, 403, 404, 409, 422].includes(e.status)
      ) {
        setPendingControl(null);
        void load().catch(() => {});
      }
      setControlError(
        e instanceof Error ? e.message : "No s’ha pogut confirmar l’operació.",
      );
    } finally {
      setControlling(false);
    }
  }
  async function markAbsent(turn: { id: number; version: number }) {
    if (controlling || !eventId) return;
    if (
      !confirm("Marcar que aquest equip no s’ha presentat i avisar el següent?")
    )
      return;
    setControlling(true);
    setControlError("");
    try {
      await api(
        `/events/${eventId}/presentations/${turn.id}/action`,
        token,
        "POST",
        {
          action: "absent",
          version: turn.version,
          operation_id: crypto.randomUUID(),
        },
      );
    } catch (e) {
      setControlError(
        e instanceof Error ? e.message : "No s’ha pogut marcar l’absència.",
      );
    } finally {
      setControlling(false);
      void load().catch(() => {});
    }
  }
  async function nominateRibo(groupId: number | null) {
    if (controlling || !eventId || !data) return;
    const team = data.projects.find((p) => p.id === groupId)?.team;
    const sent = data.projects.find(
      (p) => p.id === data.ribo_candidate_id,
    )?.team;
    if (
      !confirm(
        groupId === null
          ? `Retirar ${sent} del premi Josep Maria Ribó?`
          : sent
            ? `Només podeu enviar un equip. Enviar ${team} a Josep Maria Ribó en lloc de ${sent}?`
            : `Enviar ${team} a Josep Maria Ribó? Anirà a fer la demo al jurat del premi.`,
      )
    )
      return;
    setControlling(true);
    setControlError("");
    try {
      await api(`/events/${eventId}/ribo-candidate`, token, "PUT", {
        group_id: groupId,
      });
    } catch (e) {
      setControlError(
        e instanceof Error ? e.message : "No s’ha pogut desar el candidat.",
      );
    } finally {
      setControlling(false);
      void load().catch(() => {});
    }
  }
  function riboControl(project: Project) {
    if (!project.ribo_prize || !data?.can_nominate_ribo) return null;
    if (data.ribo_candidate_id === project.id)
      return (
        <div className="company-ribo-sent">
          <strong>✓ Enviat a Josep Maria Ribó</strong>
          <Button
            variant="outline"
            disabled={controlling}
            onClick={() => void nominateRibo(null)}
          >
            Retirar
          </Button>
        </div>
      );
    return (
      <Button
        variant="outline"
        disabled={controlling}
        onClick={() => void nominateRibo(project.id)}
      >
        Enviar a Josep Maria Ribó
      </Button>
    );
  }
  async function authenticate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ access_token: string }>(
        invite ? "/setup" : "/login",
        "",
        "POST",
        invite ? { token: invite, password } : { email, password },
      );
      sessionStorage.setItem("company-portal-session", result.access_token);
      setToken(result.access_token);
      setInvite("");
      setPassword("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No s’ha pogut iniciar sessió.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="company-portal">
      <header className="company-header">
        <div className="company-live-brand">
          <Image
            src="/hackeps/isotip.svg"
            alt="HackEPS"
            width={64}
            height={40}
          />
        </div>
        <span className="company-header-title">Portal d’empreses</span>
        {token && (
          <Button
            onClick={() =>
              navigate(() => {
                void api("/logout", token, "POST").catch(() => {});
                sessionStorage.removeItem("company-portal-session");
                setToken("");
                setPendingControl(null);
                setData(null);
                setEventId("");
                setEvents([]);
                setSelected(null);
              })
            }
          >
            Sortir
          </Button>
        )}
      </header>
      <div className="company-content">
        {data && (
          <div className="company-identity">
            <CompanyLogo name={data.company} />
            <div>
              <p className="company-eyebrow">Espai de valoració</p>
              <h1>{data.company}</h1>
            </div>
          </div>
        )}
        {error && (
          <p className="company-error" role="alert">
            {error}
          </p>
        )}
        {!ready ? (
          <p>Carregant…</p>
        ) : !token ? (
          <form className="company-card company-login" onSubmit={authenticate}>
            <Image
              className="company-edition-logo"
              src="/hackeps/logo-taronja.webp"
              alt="HackEPS"
              width={140}
              height={154}
            />
            <p className="company-eyebrow">Jurat i empreses</p>
            <h1>
              {invite
                ? "Crea la contrasenya de l’empresa"
                : "Accés de l’empresa"}
            </h1>
            <p>Un compte compartit, disponible des de diversos dispositius.</p>
            {!invite && (
              <label>
                Correu electrònic
                <Input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            <label>
              Contrasenya
              <Input
                type="password"
                required
                minLength={invite ? 8 : 1}
                maxLength={256}
                pattern={
                  invite ? "(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}" : undefined
                }
                title={
                  invite
                    ? "Almenys 8 caràcters, amb majúscules, minúscules i un número"
                    : undefined
                }
                autoComplete={invite ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {invite && (
              <p>
                Inclou majúscules, minúscules i un número. Si restableixes la
                contrasenya, es tancaran les altres sessions.
              </p>
            )}
            <Button disabled={busy}>
              {busy ? "Entrant…" : invite ? "Activar el compte" : "Entrar"}
            </Button>
            <p>
              Per obtenir accés o restablir la contrasenya, demana una nova
              invitació a l’organització.
            </p>
          </form>
        ) : (
          <>
            {loadingEvent ? (
              <p role="status">Preparant el teu espai…</p>
            ) : !events.length && !error ? (
              <p>
                No tens accés a l’esdeveniment actiu. Contacta amb
                l’organització.
              </p>
            ) : null}
            {events[0] && (
              <p className="company-assignment">
                {events[0].name}
                {data && activeRoom
                  ? ` · ${data.room_labels[activeRoom] || activeRoom}`
                  : ""}
              </p>
            )}
            {data?.finalized_at && (
              <p role="status">
                La valoració està tancada. Contacta amb l’organització si cal
                modificar les notes.
              </p>
            )}
            {controlError && (
              <p className="company-error" role="alert">
                {controlError}
              </p>
            )}
            {pendingControl && !controlling && (
              <div className="company-error" role="alert">
                <p>
                  No s’ha confirmat l’operació. Reintenta-la per comprovar-ne el
                  resultat sense duplicar-la.
                </p>
                <Button
                  onClick={() =>
                    void controlPresentation(pendingControl.action)
                  }
                >
                  Reintentar operació
                </Button>
              </div>
            )}
            {data?.mode === "waiting" && (
              <p role="status">
                {view === "projects"
                  ? "Els projectes apareixeran quan comenci el judging."
                  : "El judging encara no ha començat."}
              </p>
            )}
            {data?.mode === "demo" && (
              <PortalDemo
                clock={clock}
                view={view}
                onOpen={() => setView("now")}
              />
            )}
            {data?.mode === "real" && (
              <>
                {view === "now" && (
                  <div className="company-review">
                    <div className="company-project-detail">
                      {project ? (
                        <article className="company-card">
                          <span>{project.challenge}</span>
                          <h1>{project.title}</h1>
                          {project.ribo_prize && (
                            <div className="company-ribo-detail">
                              <span className="company-ribo-tag">
                                Opta al premi Josep Maria Ribó
                              </span>
                            </div>
                          )}
                          <p>
                            {project.team} · {project.members.join(", ")}
                          </p>
                          <div className="company-project-links">
                            {safeUrl(project.url) && (
                              <a
                                href={project.url!}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Veure projecte a Devpost ↗
                              </a>
                            )}
                            {safeUrl(project.repository_url) && (
                              <p>
                                <a
                                  href={project.repository_url!}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Repositori ↗
                                </a>
                              </p>
                            )}
                            {safeUrl(project.demo_url) && (
                              <p>
                                <a
                                  href={project.demo_url!}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Demo / vídeo ↗
                                </a>
                              </p>
                            )}
                            {project.materials?.try_links?.map((link) => {
                              const href = safeUrl(link);
                              if (
                                !href ||
                                href === project.demo_url ||
                                href === project.repository_url
                              )
                                return null;
                              const url = new URL(href);
                              return (
                                <p key={href}>
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {url.hostname}
                                    {url.pathname.replace(/\/$/, "")} ↗
                                  </a>
                                </p>
                              );
                            })}
                          </div>
                          {!!project.materials?.gallery?.length && (
                            <div className="company-gallery">
                              {project.materials.gallery
                                .filter((link) => safeUrl(link))
                                .map((link, i) => (
                                  <button
                                    type="button"
                                    key={link}
                                    onClick={() => setViewer(i)}
                                    aria-label={`Veure la imatge ${i + 1}`}
                                  >
                                    {/* Devpost hosts the images; next/image needs per-host config. */}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={link}
                                      alt={`Imatge ${i + 1} de ${project.title}`}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                    />
                                  </button>
                                ))}
                            </div>
                          )}
                          {viewer !== null &&
                            (() => {
                              const images = (
                                project.materials?.gallery || []
                              ).filter((link) => safeUrl(link));
                              return images[viewer] ? (
                                <ImageViewer
                                  images={images}
                                  index={viewer}
                                  title={project.title}
                                  onChange={setViewer}
                                  onClose={() => setViewer(null)}
                                />
                              ) : null;
                            })()}
                          {project.materials?.technologies && (
                            <p>
                              <strong>Tecnologies</strong> ·{" "}
                              {project.materials.technologies}
                            </p>
                          )}
                          {project.description ? (
                            <Markdown source={project.description} />
                          ) : (
                            <p className="company-description">
                              Descripció no disponible.
                            </p>
                          )}
                        </article>
                      ) : (
                        <p>
                          Selecciona un projecte o espera que comenci una
                          presentació.
                        </p>
                      )}
                    </div>
                    <div className="company-review-tools">
                      <section
                        className="company-timer"
                        aria-label="Temps de presentació"
                      >
                        <span>
                          {current
                            ? current.started_at
                              ? "Presentació en curs"
                              : "Equip a la sala · pendent d’iniciar"
                            : "Esperant l’escaneig del següent equip"}
                        </span>
                        {current && (
                          <strong role="timer">
                            {formatRemaining(remaining)}
                          </strong>
                        )}
                        {remaining !== null && remaining <= 0 && (
                          <p>
                            Temps previst esgotat. Podeu ampliar-lo o finalitzar
                            quan l’equip acabi.
                          </p>
                        )}
                        {current && (
                          <div className="company-timer-actions">
                            <p>
                              {
                                data.projects.find(
                                  (p) => p.id === current.group_id,
                                )?.team
                              }
                            </p>
                            {!current.started_at ? (
                              <Button
                                disabled={controlling || !!pendingControl}
                                onClick={() =>
                                  void controlPresentation("start")
                                }
                              >
                                Iniciar 5 minuts
                              </Button>
                            ) : (
                              <Button
                                disabled={controlling || !!pendingControl}
                                onClick={() =>
                                  void controlPresentation("extend")
                                }
                              >
                                +1 minut
                              </Button>
                            )}
                            <Button
                              disabled={controlling || !!pendingControl}
                              onClick={() => void controlPresentation("finish")}
                            >
                              Finalitzar presentació
                            </Button>
                            {controlling && (
                              <p role="status">Actualitzant la presentació…</p>
                            )}
                          </div>
                        )}
                        {!current &&
                          (() => {
                            const next = data.presentations.find(
                              (p) =>
                                p.room === activeRoom && p.state === "called",
                            );
                            return (
                              <>
                                <p>
                                  {next
                                    ? `Equip avisat: ${data.projects.find((p) => p.id === next.group_id)?.team || "següent equip"}. L’organització l’ha d’escanejar per entrar. Si entra un altre equip, aquest torna a la cua.`
                                    : "L’organització prepararà el següent equip."}
                                </p>
                                {next && (
                                  <Button
                                    disabled={controlling}
                                    onClick={() => void markAbsent(next)}
                                  >
                                    No s’ha presentat
                                  </Button>
                                )}
                              </>
                            );
                          })()}
                        {current && selected !== current.group_id && (
                          <Button
                            onClick={() =>
                              navigate(() => setSelected(current.group_id))
                            }
                          >
                            Veure el projecte que s’està presentant
                          </Button>
                        )}
                      </section>
                      {project?.ribo_prize && data.can_nominate_ribo && (
                        <section
                          className={`company-card company-ribo-panel${
                            data.ribo_candidate_id
                              ? project.id === data.ribo_candidate_id
                                ? " company-ribo-chosen"
                                : " company-ribo-passed"
                              : ""
                          }`}
                          aria-label="Premi Josep Maria Ribó"
                        >
                          <h3>Premi Josep Maria Ribó</h3>
                          <p>
                            {data.ribo_candidate_id === project.id
                              ? "Aquest és l’equip que heu enviat a fer la demo al jurat."
                              : data.ribo_candidate_id
                                ? `Ja heu enviat ${data.projects.find((p) => p.id === data.ribo_candidate_id)?.team}. Només en podeu enviar un.`
                                : "Podeu enviar un sol equip a fer la demo al jurat, en qualsevol moment."}
                          </p>
                          {riboControl(project)}
                        </section>
                      )}
                      {project && (
                        <Notes
                          key={`${eventId}:${project.id}`}
                          project={project}
                          token={token}
                          eventId={eventId}
                          onDirty={onDirty}
                          locked={
                            busy ||
                            !!data.finalized_at ||
                            controlling ||
                            pendingControl?.action === "finish"
                          }
                          onSaved={() =>
                            void load().catch(() =>
                              setError(
                                "Notes desades; no s’ha pogut actualitzar la llista.",
                              ),
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                )}
                {view === "projects" && (
                  <>
                    <h1>Projectes</h1>
                    {data.can_nominate_ribo &&
                      data.projects.some((p) => p.ribo_prize) && (
                        <p role="status">
                          Podeu enviar <strong>un sol equip</strong> dels que
                          opten al premi Josep Maria Ribó a fer la demo al
                          jurat, en qualsevol moment.{" "}
                          {data.ribo_candidate_id
                            ? `Enviat: ${data.projects.find((p) => p.id === data.ribo_candidate_id)?.team}.`
                            : "Encara no n’heu enviat cap."}
                        </p>
                      )}
                    <label>
                      Cercar
                      <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={onlyFavorites}
                        onChange={(e) => setOnlyFavorites(e.target.checked)}
                      />{" "}
                      Només favorits
                    </label>
                    <div className="company-grid">
                      {data.projects
                        .filter(
                          (p) =>
                            (!onlyFavorites || p.note.favorite) &&
                            `${p.title} ${p.team}`
                              .toLocaleLowerCase()
                              .includes(query.toLocaleLowerCase()),
                        )
                        .map((p) => (
                          <article
                            className={`company-card company-project-card${
                              p.ribo_prize && data.ribo_candidate_id
                                ? p.id === data.ribo_candidate_id
                                  ? " company-ribo-chosen"
                                  : " company-ribo-passed"
                                : ""
                            }`}
                            key={p.id}
                          >
                            <h2>{p.title}</h2>
                            <p>
                              {p.team} ·{" "}
                              {p.note.version
                                ? "Amb valoració"
                                : "Pendent de valorar"}
                            </p>
                            <p>
                              {p.note.score === null
                                ? "Sense puntuació"
                                : `${p.note.score}/10`}
                            </p>
                            {p.ribo_prize && (
                              <span className="company-ribo-tag">
                                Opta al premi Josep Maria Ribó
                              </span>
                            )}
                            <div className="company-card-actions">
                              <Button
                                onClick={() =>
                                  navigate(() => {
                                    setSelected(p.id);
                                    setView("now");
                                  })
                                }
                              >
                                Veure i anotar
                              </Button>
                              {riboControl(p)}
                            </div>
                          </article>
                        ))}
                    </div>
                  </>
                )}
              </>
            )}
            {data && (
              <nav className="company-bottom" aria-label="Portal d’empreses">
                {[
                  ["now", "Ara"],
                  ["projects", "Projectes"],
                ].map(([key, label]) => (
                  <Button
                    key={key}
                    aria-pressed={view === key}
                    onClick={() =>
                      navigate(() => {
                        if (key === "now")
                          setSelected(current?.group_id ?? null);
                        setView(key);
                      })
                    }
                  >
                    {label}
                  </Button>
                ))}
              </nav>
            )}
          </>
        )}
      </div>
    </main>
  );
}
