"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Activity,
  BarChart3,
  Clock3,
  MessageCircle,
  MessagesSquare,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
  Layers3,
} from "lucide-react";
import "./analytics.css";



type AnalyticsData = {
  period_days: number;
  period_start: string;
  period_end: string;
  users: {
    total: number;
    approved: number;
    pending: number;
    blocked: number;
    active_30d: number;
    new_period: number;
  };
  groups: {
    total: number;
    new_period: number;
    memberships: number;
  };
  messages: {
    group_total: number;
    group_period: number;
    private_total: number;
    private_period: number;
  };
  calls: {
    group_total: number;
    group_period: number;
    private_total: number;
    private_period: number;
  };
  hourly: { hour: number; group_messages: number; private_messages: number }[];
  series: {
    date: string;
    users: number;
    groups: number;
    group_messages: number;
    private_messages: number;
  }[];
};

const numberFormat = new Intl.NumberFormat("de-DE");

function formatNumber(value: number) {
  return numberFormat.format(value ?? 0);
}

function formatDate(value: string, compact = false) {
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: compact ? "2-digit" : "short",
  }).format(new Date(`${value}T12:00:00`));
}

function MetricCard({
  label,
  value,
  description,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  description: string;
  icon: typeof Users;
  accent: string;
}) {
  return (
    <article className="analytics-metric" title={`${label}: ${formatNumber(value)}. ${description}`}>
      <div className="analytics-metric-top">
        <span>{label}</span>
        <span className={`analytics-icon ${accent}`}>
          <Icon size={19} />
        </span>
      </div>
      <strong className="analytics-metric-value">
        {formatNumber(value)}
      </strong>
      <span className="analytics-metric-description">{description}</span>
    </article>
  );
}

function HourlyChart({ data }: { data: AnalyticsData["hourly"] }) {
  const max = Math.max(1, ...data.map((item) => item.group_messages + item.private_messages));
  return (
    <div className="analytics-hourly-chart" aria-label="Nachrichten nach Stunde">
      {data.map((item) => {
        const group = item.group_messages;
        const priv = item.private_messages;
        const total = group + priv;
        return (
          <div className="analytics-hourly-column" key={item.hour} title={`${String(item.hour).padStart(2, "0")}:00–${String(item.hour).padStart(2, "0")}:59 · ${formatNumber(total)} Nachrichten · Gruppe: ${formatNumber(group)} · Privat: ${formatNumber(priv)}`}>
            <div className="analytics-hourly-track"><span className="analytics-hourly-group" style={{ height: `${(group / max) * 100}%` }} /><span className="analytics-hourly-private" style={{ height: `${(priv / max) * 100}%` }} /></div>
            <small>{item.hour % 3 === 0 ? `${String(item.hour).padStart(2, "0")}` : ""}</small>
          </div>
        );
      })}
    </div>
  );
}

function ActivityChart({
  data,
}: {
  data: AnalyticsData["series"];
}) {
  const [tooltip, setTooltip] = useState<{ x: number; y: number; title: string; detail: string } | null>(null);
  const chart = useMemo(() => {
    const width = 720;
    const height = 230;
    const left = 38;
    const right = 12;
    const top = 14;
    const bottom = 32;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const max = Math.max(1, ...data.map((item) => item.group_messages + item.private_messages));
    const points = data.map((item, index) => {
      const total = item.group_messages + item.private_messages;
      const x = left + (data.length <= 1 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth);
      const y = top + plotHeight - (total / max) * plotHeight;
      return { x, y, total, group: item.group_messages, private: item.private_messages, date: item.date };
    });
    return { points, line: points.map((point) => `${point.x},${point.y}`).join(" "), area: points.length > 0 ? `${left},${top + plotHeight} ${points.map((point) => `${point.x},${point.y}`).join(" ")} ${left + plotWidth},${top + plotHeight}` : "", max, width, height, left, top, plotWidth, plotHeight };
  }, [data]);

  const labels = data.length <= 7 ? data : data.filter((_, index) => {
    const step = Math.max(1, Math.floor(data.length / 6));
    return index % step === 0 || index === data.length - 1;
  });

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (chart.points.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * chart.width;
    const svgY = ((event.clientY - rect.top) / rect.height) * chart.height;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestIndex = 0;
    for (let i = 0; i < chart.points.length; i++) {
      const point = chart.points[i];
      const distance = Math.hypot(svgX - point.x, svgY - point.y);
      if (distance < bestDistance) { bestDistance = distance; bestIndex = i; }
      if (i < chart.points.length - 1) {
        const next = chart.points[i + 1];
        const dx = next.x - point.x;
        const dy = next.y - point.y;
        const lengthSquared = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((svgX - point.x) * dx + (svgY - point.y) * dy) / lengthSquared));
        const distanceToLine = Math.hypot(svgX - (point.x + t * dx), svgY - (point.y + t * dy));
        if (distanceToLine < bestDistance) { bestDistance = distanceToLine; bestIndex = t < 0.5 ? i : i + 1; }
      }
    }
    const nearest = chart.points[bestIndex];
    const tooltipX = Math.max(12, Math.min(rect.width - 230, event.clientX - rect.left + 14));
    const tooltipY = Math.max(8, event.clientY - rect.top - 62);
    setTooltip({
      x: tooltipX,
      y: tooltipY,
      title: formatDate(nearest.date),
      detail: `${formatNumber(nearest.total)} Nachrichten · Gruppe: ${formatNumber(nearest.group)} · Privat: ${formatNumber(nearest.private)}`,
    });
  }

  return (
    <div className="analytics-chart-wrap">
      {data.length === 0 ? (
        <div className="analytics-empty">Noch keine Aktivitätsdaten vorhanden.</div>
      ) : (
        <div className="analytics-chart-interactive">
          <svg
            className="analytics-chart"
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            role="img"
            aria-label="Nachrichtenaktivität im ausgewählten Zeitraum"
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setTooltip(null)}
          >
            {[0, 1, 2, 3].map((line) => {
              const y = chart.top + (chart.plotHeight / 3) * line;
              return <g key={line}>
                <line x1={chart.left} x2={chart.left + chart.plotWidth} y1={y} y2={y} className="analytics-grid-line" />
                <text x="0" y={y + 4} className="analytics-axis-label">{formatNumber(Math.round((chart.max * (3 - line)) / 3))}</text>
              </g>;
            })}
            <polygon points={chart.area} className="analytics-chart-area" />
            <polyline points={chart.line} className="analytics-chart-line" fill="none" />
            {chart.points.map((point) => <circle key={point.date} cx={point.x} cy={point.y} r="3.5" className="analytics-chart-point" />)}
            {labels.map((item) => {
              const point = chart.points.find((entry) => entry.date === item.date);
              if (!point) return null;
              return <text key={item.date} x={point.x} y={chart.height - 8} textAnchor="middle" className="analytics-axis-label">{formatDate(item.date, true)}</text>;
            })}
          </svg>
          {tooltip && <div className="analytics-chart-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
            <strong>{tooltip.title}</strong><span>{tooltip.detail}</span>
          </div>}
        </div>
      )}
    </div>
  );
}

export default function AnalyticsDashboard() {
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [dateFrom, setDateFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 29); return d.toISOString().slice(0, 10); });
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadData = useCallback(
    async (showRefresh = false) => {
      if (showRefresh) setRefreshing(true);
      else setLoading(true);

      setError("");

      try {
        const response = await fetch(
          `/api/admin/analytics?from=${dateFrom}&to=${dateTo}`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
          },
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ?? "Analytics konnten nicht geladen werden.",
          );
        }

        setData(result as AnalyticsData);
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Ein unbekannter Fehler ist aufgetreten.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateFrom, dateTo],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totalMessages = data
    ? data.messages.group_total + data.messages.private_total
    : 0;

  const periodMessages = data
    ? data.messages.group_period + data.messages.private_period
    : 0;

  const totalCalls = data
    ? data.calls.group_total + data.calls.private_total
    : 0;

  return (
    <main className="analytics-shell">
      <aside className="analytics-sidebar">
        <a href="/hub" className="analytics-brand" aria-label="ClassHub">
          <Image src="/brand/lockup-dark.svg" alt="ClassHub" width={167} height={41} priority />
          <small>ADMIN CONSOLE</small>
        </a>

        <div className="analytics-sidebar-label">WORKSPACE</div>
        <a href="#overview" className="analytics-nav-item active">
          <BarChart3 size={18} />
          Overview
        </a>
        <a href="#engagement" className="analytics-nav-item">
          <Activity size={18} />
          Engagement
        </a>
        <a href="#communication" className="analytics-nav-item">
          <MessagesSquare size={18} />
          Communication
        </a>

        <div className="analytics-sidebar-bottom">
          <div className="analytics-secure">
            <ShieldCheck size={17} />
            <span>Administrator access</span>
          </div>
          <a href="/hub" className="analytics-back-link">
            Zurück zu ClassHub
          </a>
        </div>
      </aside>

      <section className="analytics-main">
        <header className="analytics-topbar">
          <div className="analytics-breadcrumb">
            <span>ClassHub</span>
            <span>/</span>
            <strong>Analytics</strong>
          </div>
          <div className="analytics-topbar-right">
            <span className="analytics-live-dot" />
            <span>Secure admin session</span>
          </div>
        </header>

        <div className="analytics-content">
          <section className="analytics-heading" id="overview">
            <div>
              <div className="analytics-eyebrow">PLATFORM INTELLIGENCE</div>
              <h1>Analytics Center</h1>
              <p>Ein klarer Überblick über die Entwicklung deiner Plattform.</p>
            </div>

            <div className="analytics-actions analytics-date-actions">
              <label className="analytics-date-field">
                <span>Von</span>
                <input type="date" value={dateFrom} max={dateTo} onChange={(event) => setDateFrom(event.target.value)} aria-label="Startdatum" />
              </label>
              <label className="analytics-date-field">
                <span>Bis</span>
                <input type="date" value={dateTo} min={dateFrom} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setDateTo(event.target.value)} aria-label="Enddatum" />
              </label>
              <button
                className="analytics-refresh"
                type="button"
                onClick={() => void loadData(true)}
                disabled={loading || refreshing}
              >
                <RefreshCw
                  size={16}
                  className={refreshing ? "analytics-spinning" : ""}
                />
                Aktualisieren
              </button>
            </div>
          </section>

          {error && (
            <div className="analytics-error" role="alert">
              <strong>Daten konnten nicht geladen werden</strong>
              <span>{error}</span>
              <button type="button" onClick={() => void loadData(true)}>
                Erneut versuchen
              </button>
            </div>
          )}

          <div className="analytics-section-heading">
            <div>
              <h2>Platform overview</h2>
              <p>Die wichtigsten Kennzahlen auf einen Blick.</p>
            </div>
            <span className="analytics-updated">
              <Clock3 size={14} />
              {loading ? "Lade Daten …" : "Echte Daten aus Supabase"}
            </span>
          </div>

          <div className="analytics-metrics-grid">
            <MetricCard
              label="Registrierte Nutzer"
              value={data?.users.total ?? 0}
              description={`${formatNumber(data?.users.new_period ?? 0)} neue im Zeitraum`}
              icon={Users}
              accent="blue"
            />
            <MetricCard
              label="Aktive Nutzer"
              value={data?.users.active_30d ?? 0}
              description="Aktivität innerhalb von 30 Tagen"
              icon={Activity}
              accent="purple"
            />
            <MetricCard
              label="Gruppen"
              value={data?.groups.total ?? 0}
              description={`${formatNumber(data?.groups.memberships ?? 0)} Mitgliedschaften`}
              icon={Layers3}
              accent="cyan"
            />
            <MetricCard
              label="Nachrichten gesamt"
              value={totalMessages}
              description={`${formatNumber(periodMessages)} im gewählten Zeitraum`}
              icon={MessageCircle}
              accent="green"
            />
          </div>

          <section className="analytics-panel analytics-activity-panel" id="engagement">
            <div className="analytics-panel-heading">
              <div>
                <div className="analytics-eyebrow">ENGAGEMENT</div>
                <h2>Nachrichtenaktivität</h2>
                <p>Gruppen- und Privatnachrichten zusammengefasst.</p>
              </div>
              <div className="analytics-legend">
                <span><i className="legend-blue" /> Nachrichten</span>
              </div>
            </div>
            {loading && !data ? (
              <div className="analytics-loading">Analytics werden geladen …</div>
            ) : (
              <ActivityChart data={data?.series ?? []} />
            )}
            <div className="analytics-hourly-heading">
              <div>
                <div className="analytics-eyebrow">TAGESVERLAUF</div>
                <h3>Nachrichten nach Uhrzeit</h3>
                <p>Über den Balken schweben, um Gruppen- und Privatnachrichten je Stunde zu sehen.</p>
              </div>
              <div className="analytics-hourly-legend"><span><i className="legend-hour-group" /> Gruppe</span><span><i className="legend-hour-private" /> Privat</span></div>
            </div>
            {loading && !data ? <div className="analytics-loading">Stunden werden geladen …</div> : <HourlyChart data={data?.hourly ?? []} />}
            <div className="analytics-chart-footer">
              <div>
                <span>Nachrichten im Zeitraum</span>
                <strong>{formatNumber(periodMessages)}</strong>
              </div>
              <div>
                <span>Davon Gruppen</span>
                <strong>{formatNumber(data?.messages.group_period ?? 0)}</strong>
              </div>
              <div>
                <span>Davon privat</span>
                <strong>{formatNumber(data?.messages.private_period ?? 0)}</strong>
              </div>
            </div>
          </section>

          <section className="analytics-lower-grid" id="communication">
            <article className="analytics-panel">
              <div className="analytics-panel-heading">
                <div>
                  <div className="analytics-eyebrow">COMMUNICATION</div>
                  <h2>Nachrichten</h2>
                  <p>Kommunikationsvolumen</p>
                </div>
                <MessagesSquare size={20} className="analytics-heading-icon" />
              </div>
              <div className="analytics-stat-row">
                <span>Gruppennachrichten</span>
                <strong>{formatNumber(data?.messages.group_total ?? 0)}</strong>
              </div>
              <div className="analytics-stat-row">
                <span>Private Nachrichten</span>
                <strong>{formatNumber(data?.messages.private_total ?? 0)}</strong>
              </div>
              <div className="analytics-stat-row total">
                <span>Insgesamt</span>
                <strong>{formatNumber(totalMessages)}</strong>
              </div>
            </article>

            <article className="analytics-panel">
              <div className="analytics-panel-heading">
                <div>
                  <div className="analytics-eyebrow">CALLS</div>
                  <h2>Anrufe</h2>
                  <p>Gesamte Anrufaktivität</p>
                </div>
                <Video size={20} className="analytics-heading-icon" />
              </div>
              <div className="analytics-stat-row">
                <span>Gruppenanrufe</span>
                <strong>{formatNumber(data?.calls.group_total ?? 0)}</strong>
              </div>
              <div className="analytics-stat-row">
                <span>Private Anrufe</span>
                <strong>{formatNumber(data?.calls.private_total ?? 0)}</strong>
              </div>
              <div className="analytics-stat-row total">
                <span>Insgesamt</span>
                <strong>{formatNumber(totalCalls)}</strong>
              </div>
            </article>

            <article className="analytics-panel">
              <div className="analytics-panel-heading">
                <div>
                  <div className="analytics-eyebrow">USER STATUS</div>
                  <h2>Nutzerstatus</h2>
                  <p>Verteilung aller Accounts</p>
                </div>
                <Users size={20} className="analytics-heading-icon" />
              </div>
              <div className="analytics-status-list">
                <div><i className="status-approved" /><span>Freigegeben</span><strong>{formatNumber(data?.users.approved ?? 0)}</strong></div>
                <div><i className="status-pending" /><span>Ausstehend</span><strong>{formatNumber(data?.users.pending ?? 0)}</strong></div>
                <div><i className="status-blocked" /><span>Gesperrt</span><strong>{formatNumber(data?.users.blocked ?? 0)}</strong></div>
              </div>
            </article>
          </section>

          <footer className="analytics-footer">
            <span><ShieldCheck size={14} /> ClassHub Analytics · Geschützter Administratorbereich</span>
            <span>
              {data
                ? `Zeitraum: ${formatDate(data.period_start)} – ${formatDate(data.period_end)}`
                : "Warte auf Daten"}
            </span>
          </footer>
        </div>
      </section>
    </main>
  );
}
