import { useState, useEffect, useRef, useCallback } from "react";

const TABS = ["💊 영양제", "🍽️ 식단", "🏋️ 운동", "⚖️ 체중"];

// ─── NOTIFICATION SYSTEM ───
let notifPermission = "default";

async function requestNotifPermission() {
  if (!("Notification" in window)) return "denied";
  if (Notification.permission === "granted") { notifPermission = "granted"; return "granted"; }
  const result = await Notification.requestPermission();
  notifPermission = result;
  return result;
}

function sendNotification(title, body, emoji) {
  // Always try sound
  playSound();
  // Browser notification (works in background!)
  if ("Notification" in window && Notification.permission === "granted") {
    const n = new Notification(title, {
      body,
      icon: `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>${emoji || "💊"}</text></svg>`,
      tag: `health-${Date.now()}`,
      requireInteraction: true, // stays until user clicks
      silent: false,
    });
    n.onclick = () => { window.focus(); n.close(); };
    // Auto-close after 30s
    setTimeout(() => n.close(), 30000);
  }
}

function playSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    // Louder, longer alarm pattern
    const pattern = [523, 659, 784, 659, 784, 880];
    pattern.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = i < 3 ? "sine" : "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0, ctx.currentTime + i * 0.2);
      g.gain.linearRampToValueAtTime(0.3, ctx.currentTime + i * 0.2 + 0.05);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + i * 0.2 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.2); o.stop(ctx.currentTime + i * 0.2 + 0.4);
    });
  } catch (e) {}
}

async function analyzeImage(base64, type) {
  const prompts = {
    supplement: `You are a supplement identification expert. Analyze this photo of supplements/vitamins.
Return ONLY valid JSON (no markdown, no backticks):
{
  "supplements": [
    {
      "name": "supplement name in Korean",
      "dosage": "recommended dosage",
      "timing": "best time to take (아침식전/아침식후/점심식후/저녁식후/취침전)",
      "notes": "brief tip in Korean about this supplement"
    }
  ],
  "schedule": [
    { "time": "HH:MM", "items": ["supplement names"], "label": "description in Korean" }
  ],
  "warnings": "any interaction warnings in Korean or empty string"
}`,
    meal: `You are a nutritionist. Analyze this meal photo.
Return ONLY valid JSON (no markdown, no backticks):
{
  "foods": [
    { "name": "food name in Korean", "calories": 0, "protein": 0, "carbs": 0, "fat": 0 }
  ],
  "totalCalories": 0,
  "totalProtein": 0,
  "totalCarbs": 0,
  "totalFat": 0,
  "missingNutrients": ["list of nutrients this meal is lacking in Korean"],
  "recommendedSupplements": ["supplements to complement this meal in Korean"],
  "exerciseSuggestions": [
    { "name": "exercise name in Korean", "duration": "minutes", "calories": 0, "reason": "why in Korean" }
  ],
  "overallScore": 0,
  "advice": "brief dietary advice in Korean"
}`
  };

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
            { type: "text", text: prompts[type] }
          ]
        }]
      })
    });
    const data = await res.json();
    const text = data.content?.find(b => b.type === "text")?.text || "";
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch (e) {
    console.error(e);
    return null;
  }
}

function fileToBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

// ─── SUB COMPONENTS ───

function SupplementTab({ reminders, setReminders }) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [done, setDone] = useState(new Set());
  const [preview, setPreview] = useState(null);
  const fileRef = useRef();

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreview(URL.createObjectURL(file));
    setLoading(true);
    const b64 = await fileToBase64(file);
    const res = await analyzeImage(b64, "supplement");
    setLoading(false);
    if (res) {
      setResult(res);
      if (res.schedule) {
        const newR = res.schedule.map((s, i) => ({
          id: `ai${Date.now()}${i}`,
          time: s.time,
          label: s.label,
          items: s.items,
          type: "supplement",
          emoji: "💊"
        }));
        setReminders(prev => [...prev, ...newR].sort((a, b) => a.time.localeCompare(b.time)));
      }
    }
  };

  const toggleDone = (id) => setDone(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const total = reminders.length;
  const comp = reminders.filter(r => done.has(r.id)).length;

  return (
    <div>
      {/* Upload area */}
      <div style={S.uploadArea} onClick={() => fileRef.current?.click()}>
        {preview ? (
          <img src={preview} alt="" style={S.previewImg} />
        ) : (
          <>
            <div style={{ fontSize: 40 }}>📸</div>
            <p style={S.uploadText}>영양제 사진을 찍어주세요</p>
            <p style={S.uploadSub}>AI가 자동으로 인식하고 복용 스케줄을 만들어드려요</p>
          </>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={handlePhoto} style={{ display: "none" }} />
      </div>

      {loading && (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
          <p style={{ margin: "12px 0 0", color: "#64748b", fontSize: 14 }}>영양제를 분석하고 있어요...</p>
        </div>
      )}

      {/* Analysis result */}
      {result && !loading && (
        <div style={S.resultCard}>
          <h3 style={S.resultTitle}>🔬 분석 결과</h3>
          {result.supplements?.map((s, i) => (
            <div key={i} style={S.pillCard}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>💊 {s.name}</div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>복용량: {s.dosage} · {s.timing}</div>
              <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{s.notes}</div>
            </div>
          ))}
          {result.warnings && (
            <div style={S.warningBox}>⚠️ {result.warnings}</div>
          )}
        </div>
      )}

      {/* Schedule */}
      {reminders.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={S.schedHeader}>
            <h3 style={S.sectionTitle}>⏰ 오늘의 복용 스케줄</h3>
            <span style={S.badge}>{comp}/{total}</span>
          </div>
          {total > 0 && (
            <div style={S.progressBar}>
              <div style={{ ...S.progressFill, width: `${(comp / total) * 100}%` }} />
            </div>
          )}
          {reminders.map(r => (
            <div key={r.id} style={{ ...S.schedCard, opacity: done.has(r.id) ? 0.5 : 1 }} onClick={() => toggleDone(r.id)}>
              <div style={{ ...S.checkCircle, background: done.has(r.id) ? "#34d399" : "#f1f5f9", color: done.has(r.id) ? "#fff" : "#d1d5db" }}>✓</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#334155", textDecoration: done.has(r.id) ? "line-through" : "none" }}>
                  {r.emoji} {r.label}
                </div>
                {r.items && <div style={{ fontSize: 12, color: "#94a3b8" }}>{r.items.join(", ")}</div>}
              </div>
              <div style={{ fontSize: 13, color: "#94a3b8", fontWeight: 500 }}>{r.time}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MealTab() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const fileRef = useRef();

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    setLoading(true);
    const b64 = await fileToBase64(file);
    const res = await analyzeImage(b64, "meal");
    setLoading(false);
    if (res) {
      setResult(res);
      setHistory(p => [...p, { ...res, photo: url, time: new Date().toLocaleTimeString("ko", { hour: "2-digit", minute: "2-digit" }) }]);
    }
  };

  const dayCalories = history.reduce((s, h) => s + (h.totalCalories || 0), 0);
  const dayProtein = history.reduce((s, h) => s + (h.totalProtein || 0), 0);

  return (
    <div>
      <div style={S.uploadArea} onClick={() => fileRef.current?.click()}>
        {preview ? (
          <img src={preview} alt="" style={S.previewImg} />
        ) : (
          <>
            <div style={{ fontSize: 40 }}>🍽️</div>
            <p style={S.uploadText}>식단 사진을 찍어주세요</p>
            <p style={S.uploadSub}>AI가 영양소를 분석하고 필요한 영양제와 운동을 추천해요</p>
          </>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={handlePhoto} style={{ display: "none" }} />
      </div>

      {loading && (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
          <p style={{ margin: "12px 0 0", color: "#64748b", fontSize: 14 }}>식단을 분석하고 있어요...</p>
        </div>
      )}

      {/* Day summary */}
      {history.length > 0 && (
        <div style={S.daySummary}>
          <div style={S.dayStat}>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#f97316" }}>{dayCalories}</div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>kcal 섭취</div>
          </div>
          <div style={S.dayStat}>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#3b82f6" }}>{dayProtein}g</div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>단백질</div>
          </div>
          <div style={S.dayStat}>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#34d399" }}>{history.length}</div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>식사 기록</div>
          </div>
        </div>
      )}

      {result && !loading && (
        <>
          {/* Score */}
          <div style={{ textAlign: "center", margin: "16px 0 8px" }}>
            <div style={{ fontSize: 48, fontWeight: 800, color: (result.overallScore || 0) >= 70 ? "#34d399" : "#f59e0b" }}>
              {result.overallScore || "?"}
            </div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>식단 점수</div>
          </div>

          {/* Nutrients */}
          <div style={S.resultCard}>
            <h3 style={S.resultTitle}>📊 영양소 분석</h3>
            {result.foods?.map((f, i) => (
              <div key={i} style={{ ...S.pillCard, borderLeft: "3px solid #f97316" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>{f.name}</div>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                  {f.calories}kcal · 단 {f.protein}g · 탄 {f.carbs}g · 지 {f.fat}g
                </div>
              </div>
            ))}
            {result.advice && <p style={{ fontSize: 13, color: "#64748b", marginTop: 12, lineHeight: 1.5 }}>💡 {result.advice}</p>}
          </div>

          {/* Missing nutrients */}
          {result.missingNutrients?.length > 0 && (
            <div style={S.resultCard}>
              <h3 style={S.resultTitle}>⚠️ 부족한 영양소</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {result.missingNutrients.map((n, i) => (
                  <span key={i} style={S.nutrientTag}>{n}</span>
                ))}
              </div>
              {result.recommendedSupplements?.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 6 }}>💊 추천 보충 영양제</div>
                  {result.recommendedSupplements.map((s, i) => (
                    <span key={i} style={{ ...S.nutrientTag, background: "#ede9fe", color: "#7c3aed" }}>{s}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Exercise suggestions */}
          {result.exerciseSuggestions?.length > 0 && (
            <div style={S.resultCard}>
              <h3 style={S.resultTitle}>🏋️ 추천 운동</h3>
              {result.exerciseSuggestions.map((ex, i) => (
                <div key={i} style={{ ...S.pillCard, borderLeft: "3px solid #34d399" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>{ex.name}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{ex.duration}분 · {ex.calories}kcal 소모</div>
                  <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{ex.reason}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ExerciseTab() {
  const [log, setLog] = useState([]);
  const [name, setName] = useState("");
  const [mins, setMins] = useState("30");
  const [active, setActive] = useState(null);
  const [timer, setTimer] = useState(0);
  const timerRef = useRef();

  const addExercise = () => {
    if (!name.trim()) return;
    setLog(p => [...p, { id: Date.now(), name: name.trim(), mins: parseInt(mins), done: false, time: new Date().toLocaleTimeString("ko", { hour: "2-digit", minute: "2-digit" }) }]);
    setName(""); setMins("30");
  };

  const startTimer = (ex) => {
    setActive(ex);
    setTimer(ex.mins * 60);
  };

  useEffect(() => {
    if (timer <= 0) { if (active) { playSound(); setActive(null); } return; }
    timerRef.current = setTimeout(() => setTimer(t => t - 1), 1000);
    return () => clearTimeout(timerRef.current);
  }, [timer, active]);

  const totalMins = log.reduce((s, l) => s + l.mins, 0);

  return (
    <div>
      {active && (
        <div style={S.timerCard}>
          <div style={{ fontSize: 14, color: "#64748b" }}>🏃 {active.name}</div>
          <div style={{ fontSize: 40, fontWeight: 800, color: "#3b82f6", margin: "8px 0" }}>
            {Math.floor(timer / 60)}:{String(timer % 60).padStart(2, "0")}
          </div>
          <button style={{ ...S.btnDanger, width: "100%" }} onClick={() => { setActive(null); setTimer(0); }}>중지</button>
        </div>
      )}

      <div style={S.daySummary}>
        <div style={S.dayStat}>
          <div style={{ fontSize: 22, fontWeight: 800, color: "#34d399" }}>{totalMins}</div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>총 운동(분)</div>
        </div>
        <div style={S.dayStat}>
          <div style={{ fontSize: 22, fontWeight: 800, color: "#3b82f6" }}>{log.length}</div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>운동 횟수</div>
        </div>
      </div>

      {/* Quick add */}
      <div style={S.resultCard}>
        <h3 style={S.resultTitle}>➕ 운동 기록</h3>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input style={S.input} placeholder="운동명" value={name} onChange={e => setName(e.target.value)} />
          <input style={{ ...S.input, width: 70, flex: "none" }} type="number" value={mins} onChange={e => setMins(e.target.value)} />
          <span style={{ alignSelf: "center", fontSize: 12, color: "#94a3b8" }}>분</span>
        </div>
        <button style={{ ...S.btnPrimary, width: "100%" }} onClick={addExercise}>추가</button>
      </div>

      {/* Quick buttons */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {["걷기 30분", "달리기 20분", "스쿼트 15분", "스트레칭 10분", "플랭크 5분", "요가 30분"].map(q => {
          const [n, m] = q.split(" ");
          return (
            <button key={q} style={S.quickBtn} onClick={() => {
              setLog(p => [...p, { id: Date.now(), name: n, mins: parseInt(m), time: new Date().toLocaleTimeString("ko", { hour: "2-digit", minute: "2-digit" }) }]);
            }}>🏃 {q}</button>
          );
        })}
      </div>

      {/* Log */}
      {log.length > 0 && (
        <div style={{ marginTop: 16 }}>
          {log.map(l => (
            <div key={l.id} style={S.schedCard}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#334155" }}>🏋️ {l.name}</div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>{l.time} · {l.mins}분</div>
              </div>
              <button style={S.timerBtn} onClick={() => startTimer(l)}>⏱️</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function WeightTab() {
  const [records, setRecords] = useState([
    { date: "04/04", weight: 58.2 },
    { date: "04/06", weight: 57.8 },
    { date: "04/08", weight: 57.5 },
  ]);
  const [newWeight, setNewWeight] = useState("");
  const [goal, setGoal] = useState("55");

  const addWeight = () => {
    if (!newWeight) return;
    const today = new Date();
    const label = `${String(today.getMonth() + 1).padStart(2, "0")}/${String(today.getDate()).padStart(2, "0")}`;
    setRecords(p => [...p, { date: label, weight: parseFloat(newWeight) }]);
    setNewWeight("");
  };

  const latest = records[records.length - 1]?.weight;
  const diff = latest && goal ? (latest - parseFloat(goal)).toFixed(1) : null;
  const maxW = Math.max(...records.map(r => r.weight), 0);
  const minW = Math.min(...records.map(r => r.weight), 100);
  const range = maxW - minW || 1;

  return (
    <div>
      {/* Current status */}
      <div style={{ textAlign: "center", padding: "16px 0" }}>
        <div style={{ fontSize: 48, fontWeight: 800, color: "#1e293b" }}>{latest || "—"}<span style={{ fontSize: 18 }}>kg</span></div>
        {diff && (
          <div style={{ fontSize: 13, color: parseFloat(diff) > 0 ? "#f97316" : "#34d399", marginTop: 4 }}>
            목표까지 {Math.abs(parseFloat(diff))}kg {parseFloat(diff) > 0 ? "감량 필요" : "달성! 🎉"}
          </div>
        )}
      </div>

      {/* Chart */}
      {records.length > 1 && (
        <div style={S.chartBox}>
          <svg viewBox={`0 0 ${records.length * 60} 120`} style={{ width: "100%", height: 120 }}>
            {/* Goal line */}
            {goal && (
              <line
                x1="0" x2={records.length * 60}
                y1={100 - ((parseFloat(goal) - minW) / range) * 80 - 10}
                y2={100 - ((parseFloat(goal) - minW) / range) * 80 - 10}
                stroke="#34d399" strokeDasharray="4 4" strokeWidth="1"
              />
            )}
            {/* Line */}
            <polyline
              fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              points={records.map((r, i) => `${i * 60 + 30},${100 - ((r.weight - minW) / range) * 80 - 10}`).join(" ")}
            />
            {/* Dots + labels */}
            {records.map((r, i) => {
              const x = i * 60 + 30;
              const y = 100 - ((r.weight - minW) / range) * 80 - 10;
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r="4" fill="#3b82f6" />
                  <text x={x} y={y - 10} textAnchor="middle" fontSize="10" fill="#64748b" fontWeight="600">{r.weight}</text>
                  <text x={x} y={115} textAnchor="middle" fontSize="9" fill="#94a3b8">{r.date}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Input */}
      <div style={S.resultCard}>
        <h3 style={S.resultTitle}>📝 오늘 체중 기록</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input style={S.input} type="number" step="0.1" placeholder="체중 (kg)" value={newWeight} onChange={e => setNewWeight(e.target.value)} />
          <button style={{ ...S.btnPrimary, flex: "none", padding: "10px 20px" }} onClick={addWeight}>기록</button>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
          <span style={{ fontSize: 12, color: "#94a3b8" }}>🎯 목표</span>
          <input style={{ ...S.input, width: 80 }} type="number" step="0.1" value={goal} onChange={e => setGoal(e.target.value)} />
          <span style={{ fontSize: 12, color: "#94a3b8" }}>kg</span>
        </div>
      </div>

      {/* Tips */}
      <div style={{ ...S.resultCard, background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
        <div style={{ fontSize: 13, color: "#16a34a", lineHeight: 1.6 }}>
          💡 <b>체중계 연동 팁</b><br />
          스마트 체중계 앱(삼성헬스, Apple 건강 등)에서 체중을 확인한 후 여기에 기록하면 식단·영양제·운동 데이터와 함께 통합 관리할 수 있어요!
        </div>
      </div>
    </div>
  );
}

// ─── MAIN APP ───

export default function App() {
  const [tab, setTab] = useState(0);
  const [reminders, setReminders] = useState([]);
  const [notifStatus, setNotifStatus] = useState(
    "Notification" in window ? Notification.permission : "denied"
  );
  const [firedAlarms, setFiredAlarms] = useState(new Set());

  // Request notification on mount
  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      // Will request on first interaction
    }
  }, []);

  // BACKGROUND ALARM CHECKER — runs every 10s even in background
  useEffect(() => {
    const check = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      reminders.forEach(r => {
        const key = `${r.id}-${hhmm}`;
        if (r.time === hhmm && !firedAlarms.has(key)) {
          setFiredAlarms(prev => new Set([...prev, key]));
          sendNotification(
            `${r.emoji} ${r.label}`,
            `지금 ${r.label} 시간이에요!`,
            r.emoji
          );
        }
      });
    };
    check();
    const interval = setInterval(check, 10000);
    return () => clearInterval(interval);
  }, [reminders, firedAlarms]);

  const enableNotif = async () => {
    const result = await requestNotifPermission();
    setNotifStatus(result);
  };

  return (
    <div style={S.root}>
      {/* Notification banner */}
      {notifStatus !== "granted" && notifStatus !== "denied" && (
        <div style={S.notifBanner} onClick={enableNotif}>
          <span style={{ fontSize: 16 }}>🔔</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#1e40af" }}>알림 허용하기</div>
            <div style={{ fontSize: 11, color: "#3b82f6" }}>앱을 안 열어도 시간에 맞춰 알림이 와요</div>
          </div>
          <span style={{ fontSize: 12, color: "#3b82f6", fontWeight: 600 }}>허용 →</span>
        </div>
      )}
      {notifStatus === "granted" && (
        <div style={S.notifOk}>
          ✅ 백그라운드 알림 활성화됨 — 브라우저만 켜두면 알림이 와요
        </div>
      )}

      {/* Header */}
      <div style={S.header}>
        <h1 style={S.appTitle}>🌿 마이 헬스케어</h1>
        <p style={S.appSub}>AI 영양제 · 식단 · 운동 · 체중 관리</p>
      </div>

      {/* Tabs */}
      <div style={S.tabBar}>
        {TABS.map((t, i) => (
          <button key={i} onClick={() => setTab(i)} style={{ ...S.tabBtn, ...(tab === i ? S.tabActive : {}) }}>
            {t}
          </button>
        ))}
      </div>

      {/* Content */}
      <div style={S.content}>
        {tab === 0 && <SupplementTab reminders={reminders} setReminders={setReminders} />}
        {tab === 1 && <MealTab />}
        {tab === 2 && <ExerciseTab />}
        {tab === 3 && <WeightTab />}
      </div>
    </div>
  );
}

// ─── STYLES ───

const S = {
  root: {
    fontFamily: "'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif",
    maxWidth: 440,
    margin: "0 auto",
    minHeight: "100vh",
    background: "#f8fafc",
    paddingBottom: 40,
  },
  header: { padding: "16px 20px 8px", textAlign: "center" },
  appTitle: { fontSize: 22, fontWeight: 800, color: "#1e293b", margin: 0 },
  appSub: { fontSize: 12, color: "#94a3b8", marginTop: 4 },
  notifBanner: {
    display: "flex", alignItems: "center", gap: 10, margin: "12px 12px 0",
    padding: "12px 16px", background: "#dbeafe", borderRadius: 12, cursor: "pointer",
    border: "1px solid #93c5fd", animation: "pulse 2s ease-in-out infinite",
  },
  notifOk: {
    margin: "12px 12px 0", padding: "8px 14px", background: "#f0fdf4",
    borderRadius: 10, fontSize: 12, color: "#16a34a", textAlign: "center",
    border: "1px solid #bbf7d0",
  },
  // Tabs
  tabBar: { display: "flex", gap: 4, padding: "12px 12px 0", borderBottom: "1px solid #e2e8f0" },
  tabBtn: {
    flex: 1, padding: "10px 0", fontSize: 12, fontWeight: 600, background: "none",
    border: "none", borderBottom: "2px solid transparent", color: "#94a3b8", cursor: "pointer",
    transition: "all 0.2s",
  },
  tabActive: { color: "#3b82f6", borderBottomColor: "#3b82f6" },
  content: { padding: "16px 16px 24px" },
  // Upload
  uploadArea: {
    border: "2px dashed #cbd5e1", borderRadius: 16, padding: 28, textAlign: "center",
    cursor: "pointer", background: "#fff", transition: "border-color 0.2s",
    position: "relative", overflow: "hidden", minHeight: 140,
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
  },
  uploadText: { fontSize: 15, fontWeight: 700, color: "#334155", margin: "8px 0 4px" },
  uploadSub: { fontSize: 12, color: "#94a3b8", margin: 0, lineHeight: 1.4 },
  previewImg: { width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 12 },
  // Loading
  loadingBox: { textAlign: "center", padding: 32 },
  spinner: {
    width: 32, height: 32, border: "3px solid #e2e8f0", borderTopColor: "#3b82f6",
    borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto",
  },
  // Results
  resultCard: { background: "#fff", borderRadius: 14, padding: 16, marginTop: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" },
  resultTitle: { fontSize: 15, fontWeight: 700, color: "#1e293b", margin: "0 0 12px" },
  pillCard: {
    background: "#f8fafc", borderRadius: 10, padding: "10px 12px", marginBottom: 8,
    borderLeft: "3px solid #a78bfa",
  },
  warningBox: {
    background: "#fef3c7", borderRadius: 10, padding: "10px 12px", marginTop: 8,
    fontSize: 13, color: "#92400e", lineHeight: 1.5,
  },
  nutrientTag: {
    display: "inline-block", padding: "4px 10px", borderRadius: 20, fontSize: 12,
    fontWeight: 600, background: "#fee2e2", color: "#dc2626",
  },
  // Schedule
  schedHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  sectionTitle: { fontSize: 15, fontWeight: 700, color: "#1e293b", margin: 0 },
  badge: { fontSize: 12, fontWeight: 700, color: "#3b82f6", background: "#dbeafe", padding: "2px 10px", borderRadius: 20 },
  progressBar: { height: 5, background: "#e2e8f0", borderRadius: 4, marginBottom: 12, overflow: "hidden" },
  progressFill: { height: "100%", background: "#3b82f6", borderRadius: 4, transition: "width 0.4s" },
  schedCard: {
    display: "flex", alignItems: "center", gap: 12, background: "#fff", borderRadius: 12,
    padding: "12px 14px", marginBottom: 6, boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
    cursor: "pointer", transition: "opacity 0.2s",
  },
  checkCircle: {
    width: 26, height: 26, borderRadius: "50%", display: "flex", alignItems: "center",
    justifyContent: "center", fontSize: 13, fontWeight: 700, flexShrink: 0,
  },
  // Day summary
  daySummary: { display: "flex", gap: 8, marginTop: 12 },
  dayStat: { flex: 1, background: "#fff", borderRadius: 12, padding: 14, textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" },
  // Chart
  chartBox: { background: "#fff", borderRadius: 14, padding: 16, marginTop: 12, overflow: "auto" },
  // Inputs
  input: {
    flex: 1, padding: "10px 12px", border: "1.5px solid #e2e8f0", borderRadius: 10,
    fontSize: 14, outline: "none", background: "#f8fafc",
  },
  btnPrimary: {
    padding: "10px 0", background: "#3b82f6", color: "#fff", border: "none",
    borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: "pointer",
  },
  btnDanger: {
    padding: "10px 0", background: "#ef4444", color: "#fff", border: "none",
    borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: "pointer",
  },
  quickBtn: {
    padding: "8px 14px", background: "#fff", border: "1px solid #e2e8f0",
    borderRadius: 20, fontSize: 12, fontWeight: 600, color: "#334155", cursor: "pointer",
  },
  timerCard: {
    background: "#eff6ff", borderRadius: 16, padding: 24, textAlign: "center", marginBottom: 12,
    border: "1px solid #bfdbfe",
  },
  timerBtn: {
    width: 36, height: 36, borderRadius: "50%", border: "1px solid #e2e8f0",
    background: "#f8fafc", fontSize: 16, cursor: "pointer", display: "flex",
    alignItems: "center", justifyContent: "center",
  },
};

// Add spinner animation
const styleEl = document.createElement("style");
styleEl.textContent = `@keyframes spin { to { transform: rotate(360deg); } } @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.7; } }`;
document.head.appendChild(styleEl);
