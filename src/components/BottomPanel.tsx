import { AlertTriangle, CheckCircle2, CircleCheck, Info, Play, TriangleAlert, X } from "lucide-react";
import { useMemo, useState } from "react";
import { getAssetById } from "../domain/substation";
import type { AlarmEvent, TelemetrySample } from "../domain/types";
import TrendChart from "./TrendChart";

interface BottomPanelProps {
  selectedAssetId: string;
  history: TelemetrySample[];
  alarms: AlarmEvent[];
  onClose: () => void;
}

export default function BottomPanel({ selectedAssetId, history, alarms, onClose }: BottomPanelProps) {
  const [expandedAlarms, setExpandedAlarms] = useState(false);
  const [ceaCheckVisible, setCeaCheckVisible] = useState(false);
  const selectedName = getAssetById(selectedAssetId)?.name ?? "Yard";
  const visibleAlarms = expandedAlarms ? alarms : alarms.slice(0, 2);

  return (
    <section className="bottom-deck panel-glass">
      <button className="deck-close icon-button" aria-label="Close telemetry deck" onClick={onClose} type="button">
        <X size={15} />
      </button>
      <div className="bottom-charts">
        <TrendChart history={history} field="mw" label={`${selectedName} - Load`} unit="MW" />
        <TrendChart history={history} field="voltage" label="Voltage Profile" color="#7ee56b" unit="kV" />
        <TrendChart history={history} field="current" label="Current" color="#55a8ff" unit="A" />
      </div>

      <div className="event-grid">
        <div className="alarms-table">
          <div className="deck-title">
            <h2>Alarms ({alarms.length} Active)</h2>
            <button onClick={() => setExpandedAlarms((expanded) => !expanded)} type="button">
              {expandedAlarms ? "Compact" : "View All Alarms"}
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Time</th>
                <th>Asset</th>
                <th>Message</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {visibleAlarms.map((alarm) => (
                <tr key={alarm.id}>
                  <td className={`severity ${alarm.severity}`}>
                    <SeverityIcon severity={alarm.severity} /> {alarm.severity}
                  </td>
                  <td>{formatTime(alarm.timestamp)}</td>
                  <td>{getAssetById(alarm.assetId)?.name ?? alarm.assetId}</td>
                  <td>{alarm.message}</td>
                  <td>{alarm.status}</td>
                </tr>
              ))}
              {!alarms.length && (
                <tr>
                  <td className="severity info">
                    <CircleCheck size={15} /> normal
                  </td>
                  <td>{formatTime(Date.now())}</td>
                  <td>System</td>
                  <td>No active telemetry alarms</td>
                  <td>clear</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="timeline-card">
          <div className="deck-title">
            <h2>132/33 kV Bay Mimic</h2>
            <button
              aria-pressed={ceaCheckVisible}
              className={ceaCheckVisible ? "active-command" : undefined}
              onClick={() => setCeaCheckVisible((visible) => !visible)}
              type="button"
            >
              CEA Check
            </button>
          </div>
          <SingleLineMimic alarms={alarms} />
          {ceaCheckVisible && <p className="mimic-note">CEA connectivity checks visible</p>}
        </div>

        <ConnectionAudit />
      </div>
    </section>
  );
}

function ConnectionAudit() {
  const [activeTab, setActiveTab] = useState<"hv" | "transformer" | "lv">("hv");
  const [lastRunAt, setLastRunAt] = useState<number | undefined>();
  const checks = useMemo(
    () => ({
      hv: [
        ["Line V-Kota (1) to Bus-1", "OK"],
        ["Line V-Kota (2) to Bus-2", "OK"],
        ["132 kV bus coupler phasing", "OK"]
      ],
      transformer: [
        ["PTR-1 HV/LV bushings", "OK"],
        ["PTR-2 HV/LV bushings", "OK"],
        ["Fire protection interlock", "OK"]
      ],
      lv: [
        ["33 kV bus coupler phasing", "OK"],
        ["Feeder drops and earthing", "OK"],
        ["Capacitor bank isolation", "OK"]
      ]
    }),
    []
  );

  return (
    <div className="connection-audit">
      <div className="deck-title">
        <h2>Connection Audit</h2>
        <button onClick={() => setLastRunAt(Date.now())} type="button">
          <Play size={12} /> Re-run Audit
        </button>
      </div>
      <div className="audit-tabs">
        <button className={activeTab === "hv" ? "active" : undefined} onClick={() => setActiveTab("hv")} type="button">
          HV
        </button>
        <button
          className={activeTab === "transformer" ? "active" : undefined}
          onClick={() => setActiveTab("transformer")}
          type="button"
        >
          Transformer
        </button>
        <button className={activeTab === "lv" ? "active" : undefined} onClick={() => setActiveTab("lv")} type="button">
          LV
        </button>
      </div>
      {lastRunAt && <p className="audit-run">Last run {formatTime(lastRunAt)} IST</p>}
      <div className="audit-list">
        {checks[activeTab].map(([label, value]) => (
          <div className="audit-row" key={label}>
            <span>
              <CheckCircle2 size={13} /> {label}
            </span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function SingleLineMimic({ alarms }: { alarms: AlarmEvent[] }) {
  const alarmed = new Set(alarms.map((alarm) => alarm.assetId));
  const bayTone = (assetId: string) => (alarmed.has(assetId) ? "alarm" : "normal");

  return (
    <svg className="sld-mimic" viewBox="0 0 560 150" role="img" aria-label="132/33 kV single line mimic">
      <line x1="28" y1="30" x2="532" y2="30" className="sld-bus hv" />
      <line x1="28" y1="112" x2="532" y2="112" className="sld-bus lv" />
      <line x1="28" y1="45" x2="532" y2="45" className="sld-bus hv muted" />
      <text x="28" y="18">132 kV DOUBLE BUS</text>
      <text x="28" y="141">33 kV BUS SECTION I / II</text>

      <Bay x={72} topLabel="V-KOTA" assetId="line-132-vkota-1" tone={bayTone("line-132-vkota-1")} />
      <TransformerBay x={190} label="PTR-1 31.5" tone={bayTone("ptr-1")} />
      <TransformerBay x={306} label="PTR-2 31.5" tone={bayTone("ptr-2")} />
      <Bay x={424} topLabel="SANTHI" assetId="line-132-santhipuram-1" tone={bayTone("line-132-santhipuram-1")} />
      <Bay x={500} topLabel="COUPLER" assetId="bay-132-bus-coupler" tone={bayTone("bay-132-bus-coupler")} />

      {[72, 152, 232, 312, 392, 472].map((x, index) => (
        <g key={x}>
          <line x1={x} y1="112" x2={x} y2="132" className="sld-drop feeder" />
          <circle cx={x} cy="121" r="4" className="sld-device" />
          <text x={x - 24} y="148">{`FDR ${index + 1}`}</text>
        </g>
      ))}
    </svg>
  );
}

function Bay({ x, topLabel, tone }: { x: number; topLabel: string; assetId: string; tone: string }) {
  return (
    <g className={`sld-bay ${tone}`}>
      <line x1={x} y1="30" x2={x} y2="82" className="sld-drop" />
      <rect x={x - 7} y="45" width="14" height="10" rx="1" className="sld-device" />
      <path d={`M ${x - 10} 66 L ${x + 10} 56`} className="sld-isolator" />
      <text x={x - 34} y="96">{topLabel}</text>
    </g>
  );
}

function TransformerBay({ x, label, tone }: { x: number; label: string; tone: string }) {
  return (
    <g className={`sld-bay ${tone}`}>
      <line x1={x} y1="30" x2={x} y2="112" className="sld-drop" />
      <rect x={x - 7} y="44" width="14" height="10" rx="1" className="sld-device" />
      <path d={`M ${x - 11} 64 L ${x + 11} 55`} className="sld-isolator" />
      <circle cx={x - 6} cy="82" r="8" className="sld-transformer" />
      <circle cx={x + 6} cy="82" r="8" className="sld-transformer" />
      <rect x={x - 7} y="98" width="14" height="10" rx="1" className="sld-device" />
      <text x={x - 31} y="130">{label}</text>
    </g>
  );
}

function SeverityIcon({ severity }: { severity: string }) {
  if (severity === "critical" || severity === "high") return <TriangleAlert size={15} />;
  if (severity === "medium" || severity === "low") return <AlertTriangle size={15} />;
  return <Info size={15} />;
}

function formatTime(timestamp: number) {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata"
  }).format(timestamp);
}
