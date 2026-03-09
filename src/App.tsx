import React, { useState, useEffect, useRef } from "react";
import { Lightbulb, Power, Clock, Zap, Activity, Settings, Plus, Edit2, Brain, Map, BarChart2, AlertTriangle, CheckCircle, XCircle, Loader2 } from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";

type Light = {
  id: number;
  name: string;
  location: string;
  status: "ON" | "OFF";
  energy_usage: number;
  lat: number;
  lng: number;
  fault_count: number;
  turn_on_time: string;
  turn_off_time: string;
  schedule_active: boolean;
};

type Stats = { total: number; active: number; inactive: number; totalEnergy: number; };

type Anomaly = {
  light_id: number;
  light_name: string;
  severity: "low" | "medium" | "high";
  issue: string;
  recommendation: string;
};

type AIReport = { anomalies: Anomaly[]; energy_tip: string; summary: string; };
type PredictResult = { suggested_on: string; suggested_off: string; reasoning: string; };

const TABS = ["Dashboard", "Map View", "AI Insights"] as const;
type Tab = typeof TABS[number];

const severityColors: Record<string, string> = {
  low: "border-l-amber-400 bg-amber-400/5",
  medium: "border-l-orange-500 bg-orange-500/5",
  high: "border-l-red-500 bg-red-500/5",
};
const severityBadge: Record<string, string> = {
  low: "bg-amber-400/20 text-amber-400",
  medium: "bg-orange-500/20 text-orange-400",
  high: "bg-red-500/20 text-red-400",
};

export default function App() {
  const [lights, setLights] = useState<Light[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("Dashboard");
  const [selectedLight, setSelectedLight] = useState<Light | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [aiReport, setAiReport] = useState<AIReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [predictResult, setPredictResult] = useState<PredictResult | null>(null);
  const [predictLoading, setPredictLoading] = useState<number | null>(null);
  const mapRef = useRef<any>(null);
  const leafletMapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);

  const fetchData = async () => {
    try {
      const [lightsRes, statsRes] = await Promise.all([
        fetch("/api/lights"),
        fetch("/api/stats"),
      ]);
      const lightsData = await lightsRes.json();
      const statsData = await statsRes.json();
      setLights(lightsData);
      setStats(statsData);
    } catch (error) {
      console.error("Error fetching data:", error);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, []);

  // Leaflet map init
  useEffect(() => {
    if (activeTab !== "Map View" || leafletMapRef.current) return;

    // Dynamically load Leaflet CSS
    if (!document.getElementById("leaflet-css")) {
      const link = document.createElement("link");
      link.id = "leaflet-css";
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(link);
    }

    const initMap = async () => {
      const L = await import("leaflet" as any);
      if (!mapRef.current || leafletMapRef.current) return;

      const map = L.map(mapRef.current, { center: [40.7128, -74.006], zoom: 15, zoomControl: true });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      leafletMapRef.current = map;
      updateMarkers(L, map, lights);
    };

    if (mapRef.current) initMap();
  }, [activeTab]);

  const updateMarkers = (L: any, map: any, lightData: Light[]) => {
    markersRef.current.forEach(m => m.remove());
    markersRef.current = [];

    lightData.forEach(light => {
      if (!light.lat || !light.lng) return;
      const color = light.status === "ON" ? "#34d399" : "#71717a";
      const faultWarning = light.fault_count > 2 ? "<br/><b style='color:#f87171'>⚠️ High Fault Count!</b>" : "";
      const markerHtml = `<div style="
        background:${color};
        width:18px;height:18px;border-radius:50%;
        border:3px solid white;
        box-shadow: 0 0 12px ${light.status === 'ON' ? 'rgba(52,211,153,0.7)' : 'none'};
      "></div>`;
      const icon = L.divIcon({ html: markerHtml, className: "", iconSize: [18, 18] });
      const marker = L.marker([light.lat, light.lng], { icon })
        .addTo(map)
        .bindPopup(`
          <b>${light.name}</b><br/>
          📍 ${light.location}<br/>
          Status: <b style="color:${color}">${light.status}</b><br/>
          Energy: <b>${light.energy_usage} kWh</b><br/>
          Faults: <b>${light.fault_count}</b>${faultWarning}
        `);
      markersRef.current.push(marker);
    });
  };

  useEffect(() => {
    if (leafletMapRef.current && lights.length > 0) {
      import("leaflet" as any).then(L => updateMarkers(L, leafletMapRef.current, lights));
    }
  }, [lights]);

  const toggleLight = async (id: number) => {
    await fetch(`/api/lights/${id}/toggle`, { method: "POST" });
    fetchData();
  };

  const updateSchedule = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedLight) return;
    const formData = new FormData(e.currentTarget);
    await fetch(`/api/lights/${selectedLight.id}/schedule`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        turn_on_time: formData.get("turn_on_time"),
        turn_off_time: formData.get("turn_off_time"),
        is_active: formData.get("is_active") === "on",
      }),
    });
    setIsModalOpen(false);
    fetchData();
  };

  const addLight = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    await fetch("/api/lights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        location: formData.get("location"),
        status: formData.get("status"),
        lat: parseFloat(formData.get("lat") as string) || 0,
        lng: parseFloat(formData.get("lng") as string) || 0,
      }),
    });
    setIsAddModalOpen(false);
    fetchData();
  };

  const editLight = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedLight) return;
    const formData = new FormData(e.currentTarget);
    await fetch(`/api/lights/${selectedLight.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        location: formData.get("location"),
        lat: parseFloat(formData.get("lat") as string) || selectedLight.lat,
        lng: parseFloat(formData.get("lng") as string) || selectedLight.lng,
      }),
    });
    setIsEditModalOpen(false);
    fetchData();
  };

  const runAIAnalysis = async () => {
    setAiLoading(true);
    setAiError("");
    setAiReport(null);
    try {
      const res = await fetch("/api/ai/anomalies");
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setAiReport(data);
    } catch (e: any) {
      setAiError(e.message || "AI analysis failed");
    } finally {
      setAiLoading(false);
    }
  };

  const runPredictSchedule = async (lightId: number) => {
    setPredictLoading(lightId);
    setPredictResult(null);
    try {
      const res = await fetch("/api/ai/predict-schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lightId }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setPredictResult(data);
    } catch (e: any) {
      setAiError(e.message || "Prediction failed");
    } finally {
      setPredictLoading(null);
    }
  };

  const mockChartData = [
    { time: "00:00", energy: 120 }, { time: "04:00", energy: 110 },
    { time: "08:00", energy: 40 }, { time: "12:00", energy: 10 },
    { time: "16:00", energy: 30 }, { time: "20:00", energy: 150 },
    { time: "23:59", energy: 130 },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-8">

        {/* Header */}
        <header className="flex items-center justify-between border-b border-zinc-800 pb-6">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-white flex items-center gap-3">
              <Lightbulb className="text-emerald-400" size={32} />
              Lumina IoT
            </h1>
            <p className="text-zinc-400 mt-1">Smart Street Light Management System</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 bg-zinc-900 px-4 py-2 rounded-full border border-zinc-800">
              <Activity size={16} className="text-emerald-400 animate-pulse" />
              <span className="text-sm font-medium">System Online</span>
            </div>
          </div>
        </header>

        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatCard title="Total Lights" value={stats?.total.toString() || "0"} icon={<Lightbulb className="text-blue-400" />} />
          <StatCard title="Active Lights" value={stats?.active.toString() || "0"} icon={<Power className="text-emerald-400" />} />
          <StatCard title="Inactive Lights" value={stats?.inactive.toString() || "0"} icon={<Power className="text-zinc-600" />} />
          <StatCard title="Energy Usage" value={`${stats?.totalEnergy?.toFixed(1) || "0"} kWh`} icon={<Zap className="text-amber-400" />} />
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-xl p-1 w-fit">
          {TABS.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab
                  ? "bg-emerald-500 text-white shadow-lg"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800"
              }`}
            >
              {tab === "Dashboard" && <BarChart2 size={15} />}
              {tab === "Map View" && <Map size={15} />}
              {tab === "AI Insights" && <Brain size={15} />}
              {tab}
            </button>
          ))}
        </div>

        {/* DASHBOARD TAB */}
        {activeTab === "Dashboard" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-medium">Connected Lights</h2>
                  <button onClick={() => setIsAddModalOpen(true)} className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors font-medium text-sm">
                    <Plus size={16} /> Add Light
                  </button>
                </div>
                <div className="space-y-4">
                  {lights.map((light) => (
                    <div key={light.id} className="flex items-center justify-between p-4 bg-zinc-950 border border-zinc-800 rounded-xl hover:border-zinc-700 transition-colors">
                      <div className="flex items-center gap-4">
                        <div className={`p-3 rounded-full ${light.status === "ON" ? "bg-emerald-500/10 text-emerald-400" : "bg-zinc-800 text-zinc-500"}`}>
                          <Lightbulb size={24} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-medium text-zinc-100">{light.name}</h3>
                            <span className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider border ${
                              light.status === "ON"
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : "bg-zinc-800 text-zinc-400 border-zinc-700"
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${light.status === "ON" ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-zinc-500"}`}></span>
                              {light.status}
                            </span>
                            {light.fault_count > 2 && (
                              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-red-500/10 text-red-400 border border-red-500/20">
                                <AlertTriangle size={10} /> {light.fault_count} faults
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-zinc-400 mt-0.5">{light.location}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-6">
                        <div className="text-right hidden sm:block">
                          <div className="text-sm font-mono text-zinc-300">
                            <Clock size={14} className="inline mr-1 text-zinc-500" />
                            {light.turn_on_time || "--:--"} – {light.turn_off_time || "--:--"}
                          </div>
                          <div className="text-xs mt-1 flex items-center justify-end gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${light.schedule_active ? "bg-emerald-500" : "bg-zinc-600"}`}></span>
                            <span className={light.schedule_active ? "text-emerald-500" : "text-zinc-500"}>
                              {light.schedule_active ? "Active Schedule" : "Inactive Schedule"}
                            </span>
                          </div>
                        </div>

                        <button onClick={() => { setSelectedLight(light); setIsEditModalOpen(true); }} className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors" title="Edit">
                          <Edit2 size={18} />
                        </button>
                        <button onClick={() => { setSelectedLight(light); setIsModalOpen(true); }} className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors" title="Schedule">
                          <Settings size={20} />
                        </button>
                        <button
                          onClick={() => toggleLight(light.id)}
                          className={`px-4 py-2 rounded-lg font-medium text-sm transition-all ${
                            light.status === "ON"
                              ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                              : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                          }`}
                        >
                          {light.status === "ON" ? "Turn OFF" : "Turn ON"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
                <h2 className="text-xl font-medium mb-6">Energy Consumption</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={mockChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                      <XAxis dataKey="time" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: "8px" }}
                        itemStyle={{ color: "#34d399", fontWeight: 500 }}
                        labelStyle={{ color: "#a1a1aa" }}
                        formatter={(v: number) => [`${v} kWh`, "Energy"]}
                      />
                      <Line type="monotone" dataKey="energy" stroke="#34d399" strokeWidth={3} dot={false} activeDot={{ r: 6, fill: "#34d399" }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MAP TAB */}
        {activeTab === "Map View" && (
          <div className="space-y-4">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xl font-medium flex items-center gap-2"><Map size={20} className="text-emerald-400" /> Street Light Map (OpenStreetMap)</h2>
                <div className="flex items-center gap-4 text-xs text-zinc-400">
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-emerald-400 inline-block shadow-[0_0_8px_rgba(52,211,153,0.8)]"></span> Online</span>
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-zinc-500 inline-block"></span> Offline</span>
                </div>
              </div>
              <div ref={mapRef} className="w-full rounded-xl overflow-hidden border border-zinc-700" style={{ height: "500px", zIndex: 0 }} />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {lights.map(light => (
                <div key={light.id} className={`bg-zinc-900 border rounded-xl p-3 cursor-pointer transition-all hover:border-emerald-500/50 ${light.fault_count > 2 ? "border-red-500/30" : "border-zinc-800"}`}
                  onClick={() => {
                    if (leafletMapRef.current) {
                      leafletMapRef.current.setView([light.lat, light.lng], 17);
                    }
                  }}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${light.status === "ON" ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" : "bg-zinc-500"}`}></span>
                    <p className="text-xs font-medium text-zinc-200 truncate">{light.name}</p>
                  </div>
                  <p className="text-xs text-zinc-500 truncate">{light.location}</p>
                  <p className="text-xs text-zinc-400 mt-1">{light.energy_usage} kWh · {light.fault_count} faults</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI INSIGHTS TAB */}
        {activeTab === "AI Insights" && (
          <div className="space-y-6">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-xl font-medium flex items-center gap-2"><Brain size={20} className="text-emerald-400" /> Gemini AI Analysis</h2>
                  <p className="text-zinc-400 text-sm mt-1">Real-time anomaly detection and energy optimization powered by Gemini 2.0 Flash.</p>
                </div>
                <button
                  onClick={runAIAnalysis}
                  disabled={aiLoading}
                  className="flex items-center gap-2 px-6 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white rounded-lg font-medium text-sm transition-colors"
                >
                  {aiLoading ? <Loader2 size={16} className="animate-spin" /> : <Brain size={16} />}
                  {aiLoading ? "Analyzing..." : "Run Analysis"}
                </button>
              </div>

              {aiError && (
                <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl mb-4 flex items-center gap-2 text-red-400 text-sm">
                  <XCircle size={16} /> {aiError}
                </div>
              )}

              {!aiReport && !aiLoading && !aiError && (
                <div className="text-center py-16 text-zinc-500">
                  <Brain size={48} className="mx-auto mb-4 opacity-30" />
                  <p className="font-medium">Click "Run Analysis" to get AI-powered insights about your street lights</p>
                  <p className="text-sm mt-1 text-zinc-600">Requires GEMINI_API_KEY in your .env.local file</p>
                </div>
              )}

              {aiReport && (
                <div className="space-y-6">
                  {/* Summary */}
                  <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4">
                    <p className="text-sm text-emerald-300 font-medium flex items-center gap-2"><CheckCircle size={16} /> System Summary</p>
                    <p className="text-zinc-300 mt-2 text-sm">{aiReport.summary}</p>
                  </div>

                  {/* Energy Tip */}
                  <div className="bg-amber-400/5 border border-amber-400/20 rounded-xl p-4">
                    <p className="text-sm text-amber-400 font-medium flex items-center gap-2"><Zap size={15} /> Energy Optimization Tip</p>
                    <p className="text-zinc-300 mt-2 text-sm">{aiReport.energy_tip}</p>
                  </div>

                  {/* Anomalies */}
                  <div>
                    <h3 className="text-base font-semibold text-zinc-200 mb-3 flex items-center gap-2">
                      <AlertTriangle size={16} className="text-orange-400" /> Detected Anomalies ({aiReport.anomalies?.length || 0})
                    </h3>
                    {aiReport.anomalies?.length === 0 ? (
                      <p className="text-zinc-500 text-sm">No anomalies detected. All lights appear to be functioning normally.</p>
                    ) : (
                      <div className="space-y-3">
                        {aiReport.anomalies?.map((anomaly, i) => (
                          <div key={i} className={`border-l-4 rounded-r-xl p-4 ${severityColors[anomaly.severity] || "border-l-zinc-500 bg-zinc-800/30"}`}>
                            <div className="flex items-center justify-between mb-1">
                              <p className="font-semibold text-zinc-100">{anomaly.light_name}</p>
                              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${severityBadge[anomaly.severity]}`}>{anomaly.severity}</span>
                            </div>
                            <p className="text-sm text-zinc-300">{anomaly.issue}</p>
                            <p className="text-xs text-zinc-500 mt-1.5">💡 {anomaly.recommendation}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Predictive Scheduling */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <h2 className="text-xl font-medium flex items-center gap-2 mb-2"><Clock size={20} className="text-blue-400" /> Predictive Schedule Optimizer</h2>
              <p className="text-zinc-400 text-sm mb-6">AI analyzes energy patterns to suggest optimal ON/OFF times for each light.</p>

              <div className="space-y-3">
                {lights.map(light => (
                  <div key={light.id} className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium text-zinc-100">{light.name}</p>
                        <p className="text-xs text-zinc-500 mt-0.5">Current: {light.turn_on_time || "--"} → {light.turn_off_time || "--"}</p>
                      </div>
                      <button
                        onClick={() => runPredictSchedule(light.id)}
                        disabled={predictLoading === light.id}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/20 rounded-lg text-xs font-medium transition-colors disabled:opacity-60"
                      >
                        {predictLoading === light.id ? <Loader2 size={12} className="animate-spin" /> : <Brain size={12} />}
                        Optimize
                      </button>
                    </div>
                    {predictResult && predictLoading === null && (
                      <div className="mt-3 pt-3 border-t border-zinc-800">
                        <p className="text-xs text-emerald-400 font-medium">AI Suggestion: {predictResult.suggested_on} → {predictResult.suggested_off}</p>
                        <p className="text-xs text-zinc-400 mt-1">{predictResult.reasoning}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Schedule Modal */}
      {isModalOpen && selectedLight && (
        <Modal title="Edit Schedule" onClose={() => setIsModalOpen(false)}>
          <form onSubmit={updateSchedule} className="space-y-4">
            <FormField label="Turn ON Time">
              <input type="time" name="turn_on_time" defaultValue={selectedLight.turn_on_time} required className={inputCls} />
            </FormField>
            <FormField label="Turn OFF Time">
              <input type="time" name="turn_off_time" defaultValue={selectedLight.turn_off_time} required className={inputCls} />
            </FormField>
            <div className="flex items-center gap-3 pt-2">
              <input type="checkbox" id="is_active" name="is_active" defaultChecked={!!selectedLight.schedule_active} className="w-5 h-5 rounded border-zinc-800 bg-zinc-950 text-emerald-500" />
              <label htmlFor="is_active" className="text-sm text-zinc-300 cursor-pointer">Enable automatic schedule</label>
            </div>
            <ModalButtons onCancel={() => setIsModalOpen(false)} submitLabel="Save Schedule" />
          </form>
        </Modal>
      )}

      {/* Add Light Modal */}
      {isAddModalOpen && (
        <Modal title="Add New Light" onClose={() => setIsAddModalOpen(false)}>
          <form onSubmit={addLight} className="space-y-4">
            <FormField label="Name"><input type="text" name="name" required placeholder="e.g. Street Light 5" className={inputCls} /></FormField>
            <FormField label="Location"><input type="text" name="location" required placeholder="e.g. Cedar Street" className={inputCls} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Latitude"><input type="number" step="any" name="lat" placeholder="40.7128" className={inputCls} /></FormField>
              <FormField label="Longitude"><input type="number" step="any" name="lng" placeholder="-74.0060" className={inputCls} /></FormField>
            </div>
            <FormField label="Initial Status">
              <select name="status" defaultValue="OFF" className={inputCls}>
                <option value="OFF">OFF</option>
                <option value="ON">ON</option>
              </select>
            </FormField>
            <ModalButtons onCancel={() => setIsAddModalOpen(false)} submitLabel="Add Light" />
          </form>
        </Modal>
      )}

      {/* Edit Light Modal */}
      {isEditModalOpen && selectedLight && (
        <Modal title="Edit Light Details" onClose={() => setIsEditModalOpen(false)}>
          <form onSubmit={editLight} className="space-y-4">
            <FormField label="Name"><input type="text" name="name" required defaultValue={selectedLight.name} className={inputCls} /></FormField>
            <FormField label="Location"><input type="text" name="location" required defaultValue={selectedLight.location} className={inputCls} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Latitude"><input type="number" step="any" name="lat" defaultValue={selectedLight.lat} className={inputCls} /></FormField>
              <FormField label="Longitude"><input type="number" step="any" name="lng" defaultValue={selectedLight.lng} className={inputCls} /></FormField>
            </div>
            <ModalButtons onCancel={() => setIsEditModalOpen(false)} submitLabel="Save Changes" />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ─── Helpers ───────────────────────────────────────────────────────────────────
const inputCls = "w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all";

function StatCard({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex items-center gap-4">
      <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800">{icon}</div>
      <div>
        <p className="text-sm text-zinc-400 font-medium">{title}</p>
        <p className="text-2xl font-semibold text-white mt-1">{value}</p>
      </div>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-medium">{title}</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-white text-lg">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-zinc-300 mb-1">{label}</label>
      {children}
    </div>
  );
}

function ModalButtons({ onCancel, submitLabel }: { onCancel: () => void; submitLabel: string }) {
  return (
    <div className="pt-4 flex gap-3">
      <button type="button" onClick={onCancel} className="flex-1 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors font-medium">Cancel</button>
      <button type="submit" className="flex-1 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors font-medium">{submitLabel}</button>
    </div>
  );
}
