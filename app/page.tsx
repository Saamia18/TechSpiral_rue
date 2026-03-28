"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { ReactFlow, Background, Controls, MiniMap, useNodesState, useEdgesState, Node, Edge } from "@xyflow/react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import type { User } from "@supabase/supabase-js";
import "@xyflow/react/dist/style.css";
import {
  Search, Sparkles, ChevronRight, ChevronDown, ChevronUp,
  History, Sun, Moon, Loader2, Home, Trash2, RotateCcw, X,
  Volume2, VolumeX, Mic, MicOff,
} from "lucide-react";

interface Exploration {
  concept: string;
  explanation: string;
  concepts: string[];
  depth: number;
  collapsed: boolean;
  learningLevels: string[];
  currentLevel: number;
}

interface HistoryItem {
  id: number;
  question: string;
  answer: string;
  concepts: string[];
}

interface Result {
  answer: string;
  concepts: string[];
}

interface GraphNode {
  id: string;
  label: string;
  parentId: string | null;
  depth: number;
}

interface StarredItem {
  id: string;
  question: string;
  answer: string;
  concepts: string[];
}

interface WordTooltip {
  word: string;
  explanation: string;
  concepts: string[];
  x: number;
  y: number;
  loading: boolean;
}

type Language = 'english' | 'hindi' | 'kannada';

const LANGUAGES = [
  { code: 'english' as Language, full: 'English' },
  { code: 'hindi'   as Language, full: 'Hindi'   },
  { code: 'kannada' as Language, full: 'Kannada'  },
];

const SPEECH_LANG_MAP: Record<Language, string> = {
  english: 'en-US',
  hindi:   'hi-IN',
  kannada: 'kn-IN',
};

function detectLanguage(text: string): Language {
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kannada';
  return 'english';
}

function speakText(text: string) {
  if (typeof window === 'undefined') return;
  window.speechSynthesis.cancel();
  const lang = detectLanguage(text);
  const targetLang = SPEECH_LANG_MAP[lang];
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.9;
  utterance.pitch = 1;
  const voices = window.speechSynthesis.getVoices();
  let voice = voices.find((v) => v.lang === targetLang);
  if (!voice) voice = voices.find((v) => v.lang.startsWith(targetLang.split('-')[0]));
  if (!voice && lang !== 'english') {
    voice = voices.find((v) => v.name.toLowerCase().includes('google') && v.lang.startsWith(targetLang.split('-')[0]));
  }
  if (!voice) voice = voices.find((v) => v.lang.startsWith('en'));
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || targetLang;
  window.speechSynthesis.speak(utterance);
}

function stopSpeech() {
  if (typeof window !== 'undefined') window.speechSynthesis.cancel();
}

function SpeakerButton({ text, isDarkMode = true }: { text: string; isDarkMode?: boolean }) {
  const [speaking, setSpeaking] = useState(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const handleClick = () => {
    if (speaking) {
      stopSpeech();
      setSpeaking(false);
      if (intervalRef.current) clearInterval(intervalRef.current);
    } else {
      speakText(text);
      setSpeaking(true);
      intervalRef.current = setInterval(() => {
        if (!window.speechSynthesis.speaking) {
          setSpeaking(false);
          if (intervalRef.current) clearInterval(intervalRef.current);
        }
      }, 300);
    }
  };

  useEffect(() => () => { if (intervalRef.current) clearInterval(intervalRef.current); }, []);

  return (
    <button onClick={handleClick} title={speaking ? "Stop" : "Read aloud"}
      className={`p-2 rounded-lg transition-all duration-150
        ${speaking
          ? isDarkMode ? "bg-purple-500/30 text-purple-300" : "bg-purple-100 text-purple-600"
          : isDarkMode ? "hover:bg-white/10 text-white/40 hover:text-white/80" : "hover:bg-gray-100 text-gray-400 hover:text-gray-700"
        }`}>
      {speaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
    </button>
  );
}

function MicButton({ onResult, language, isDarkMode = true }: {
  onResult: (text: string) => void; language: Language; isDarkMode?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  const handleClick = () => {
    if (typeof window === 'undefined') return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { alert('Your browser does not support voice input. Try Chrome.'); return; }
    if (listening) { recognitionRef.current?.stop(); setListening(false); return; }
    const recognition = new SR();
    recognition.lang = SPEECH_LANG_MAP[language];
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: SpeechRecognitionEvent) => {
      onResult(event.results[0][0].transcript);
      setListening(false);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  };

  return (
    <button onClick={handleClick} title={listening ? "Stop listening" : "Speak"}
      className={`p-2 rounded-lg transition-all duration-150
        ${listening ? "bg-red-500/30 text-red-400 animate-pulse"
          : isDarkMode ? "hover:bg-white/10 text-white/40 hover:text-white/80"
          : "hover:bg-gray-100 text-gray-400 hover:text-gray-700"}`}>
      {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
    </button>
  );
}

function WordTooltipPopup({ tooltip, onConceptClick, onClose, isDarkMode }: {
  tooltip: WordTooltip;
  onConceptClick: (concept: string) => void;
  onClose: () => void;
  isDarkMode: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [onClose]);

  return (
    <div ref={ref}
      style={{ position: 'fixed', top: tooltip.y, left: tooltip.x, zIndex: 1000, maxWidth: 320 }}
      className={`rounded-2xl shadow-2xl border p-4 animate-fade-in-up
        ${isDarkMode ? "bg-[#13131a] border-white/10" : "bg-white border-gray-200"}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/20 text-amber-300">
          "{tooltip.word}"
        </span>
        <button onClick={onClose} className="ml-auto p-1 rounded-lg hover:bg-white/10 transition-colors">
          <X className="w-3.5 h-3.5 text-white/40" />
        </button>
      </div>
      {tooltip.loading ? (
        <div className="flex items-center gap-2 py-2">
          <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
          <span className={`text-sm ${isDarkMode ? "text-white/50" : "text-gray-400"}`}>Explaining in context...</span>
        </div>
      ) : (
        <>
          <p className={`text-sm leading-relaxed mb-3 ${isDarkMode ? "text-white/80" : "text-gray-700"}`}>
            {tooltip.explanation}
          </p>
          {tooltip.concepts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tooltip.concepts.map((c) => (
                <button key={c} onClick={() => { onConceptClick(c); onClose(); }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium
                    bg-purple-500/20 border border-purple-500/40 text-purple-300 hover:bg-purple-500/30 transition-all">
                  <Sparkles className="w-3 h-3" />{c}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SelectableText({ text, onWordDoubleClick, className }: {
  text: string;
  onWordDoubleClick: (word: string, x: number, y: number) => void;
  className?: string;
}) {
  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const word = selection.toString().trim().replace(/[^a-zA-Z0-9\u0900-\u097F\u0C80-\u0CFF\s-]/g, '');
    if (!word || word.length < 2) return;
    let x = e.clientX + 10;
    let y = e.clientY + 10;
    if (x + 320 > window.innerWidth) x = window.innerWidth - 340;
    if (y + 200 > window.innerHeight) y = e.clientY - 210;
    onWordDoubleClick(word, x, y);
    selection.removeAllRanges();
  }, [onWordDoubleClick]);

  return (
    <p className={`${className} select-text cursor-text`}
      onDoubleClick={handleDoubleClick}
      title="Double-click any word to explain it">
      {text}
    </p>
  );
}

function LearningTracker({ levels, currentLevel, onLevelClick, isDarkMode }: {
  levels: string[];
  currentLevel: number;
  onLevelClick: (level: string, index: number) => void;
  isDarkMode: boolean;
}) {
  if (levels.length === 0) return null;

  const levelColors = [
    { active: "from-purple-500 to-purple-600" },
    { active: "from-blue-500 to-blue-600" },
    { active: "from-teal-500 to-teal-600" },
    { active: "from-pink-500 to-pink-600" },
  ];

  return (
    <div className={`rounded-2xl p-4 border ${isDarkMode ? "bg-white/3 border-white/10" : "bg-white border-gray-200"}`}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
        <p className={`text-xs uppercase tracking-wider font-medium ${isDarkMode ? "text-white/40" : "text-gray-400"}`}>
          Learning path
        </p>
        <span className={`text-xs px-2 py-0.5 rounded-full ml-auto ${isDarkMode ? "bg-white/5 text-white/40" : "bg-gray-100 text-gray-400"}`}>
          Level {currentLevel + 1} of {levels.length}
        </span>
      </div>
      <div className="flex items-center gap-0 overflow-x-auto pb-1">
        {levels.map((level, index) => {
          const isActive = index === currentLevel;
          const isCompleted = index < currentLevel;
          const colors = levelColors[Math.min(index, levelColors.length - 1)];
          return (
            <div key={index} className="flex items-center shrink-0">
              <button onClick={() => onLevelClick(level, index)}
                className="relative flex flex-col items-center gap-1.5 px-3 py-2 rounded-xl transition-all duration-200 hover:scale-105">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-200 border
                  ${isActive
                    ? `bg-gradient-to-br ${colors.active} text-white border-transparent shadow-lg`
                    : isCompleted
                      ? `bg-gradient-to-br ${colors.active} text-white border-transparent opacity-60`
                      : isDarkMode ? "bg-white/5 border-white/10 text-white/30" : "bg-gray-100 border-gray-200 text-gray-400"
                  }`}>
                  {isCompleted ? (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/>
                    </svg>
                  ) : index + 1}
                </div>
                <span className={`text-xs font-medium max-w-20 text-center leading-tight transition-all
                  ${isActive
                    ? isDarkMode ? "text-white" : "text-gray-900"
                    : isCompleted
                      ? isDarkMode ? "text-white/60" : "text-gray-500"
                      : isDarkMode ? "text-white/25" : "text-gray-300"
                  }`}>
                  {level}
                </span>
                {isActive && (
                  <div className={`absolute -bottom-1 w-1.5 h-1.5 rounded-full bg-gradient-to-r ${colors.active}`} />
                )}
              </button>
              {index < levels.length - 1 && (
                <div className="flex items-center px-1 shrink-0 mt-[-12px]">
                  <svg className={`w-5 h-5 ${index < currentLevel ? "text-purple-500" : isDarkMode ? "text-white/10" : "text-gray-200"}`}
                    fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
                  </svg>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className={`mt-3 h-1 rounded-full overflow-hidden ${isDarkMode ? "bg-white/5" : "bg-gray-100"}`}>
        <div className="h-full rounded-full bg-gradient-to-r from-purple-500 via-blue-500 to-teal-500 transition-all duration-500"
          style={{ width: `${((currentLevel + 1) / levels.length) * 100}%` }} />
      </div>
    </div>
  );
}

function StarredPanel({ starred, onSelect, onRemove, onClose, isDarkMode }: {
  starred: StarredItem[];
  onSelect: (item: StarredItem) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
  isDarkMode: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className={`w-full max-w-lg mx-4 rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[80vh]
        ${isDarkMode ? "bg-[#13131a] border border-white/10" : "bg-white border border-gray-200"}`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-amber-400" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
            </svg>
            <h2 className={`font-semibold ${isDarkMode ? "text-white" : "text-gray-900"}`}>Starred Questions</h2>
            <span className="text-xs text-white/40 bg-white/5 px-2 py-1 rounded-full">{starred.length}</span>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 transition-colors">
            <X className={`w-5 h-5 ${isDarkMode ? "text-white/60" : "text-gray-500"}`} />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 p-4 space-y-3">
          {starred.length === 0 ? (
            <div className="text-center py-16">
              <div className="text-4xl mb-3">⭐</div>
              <p className={`text-sm ${isDarkMode ? "text-white/40" : "text-gray-400"}`}>No starred questions yet</p>
              <p className={`text-xs mt-1 ${isDarkMode ? "text-white/20" : "text-gray-300"}`}>Click the star icon on any answer to save it</p>
            </div>
          ) : (
            starred.map((item) => (
              <div key={item.id} className={`p-4 rounded-xl border transition-all ${
                isDarkMode ? "bg-white/5 border-white/10 hover:bg-white/10" : "bg-gray-50 border-gray-200 hover:bg-purple-50"}`}>
                <div className="flex items-start justify-between gap-3">
                  <button onClick={() => { onSelect(item); onClose(); }} className="flex-1 text-left">
                    <p className={`font-medium text-sm mb-1 ${isDarkMode ? "text-white" : "text-gray-900"}`}>{item.question}</p>
                    <p className={`text-xs line-clamp-2 ${isDarkMode ? "text-white/40" : "text-gray-400"}`}>{item.answer}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {item.concepts.slice(0, 3).map((c) => (
                        <span key={c} className="text-xs px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300">{c}</span>
                      ))}
                    </div>
                  </button>
                  <button onClick={() => onRemove(item.id)}
                    className="p-1.5 rounded-lg hover:bg-red-500/20 transition-colors group shrink-0">
                    <X className="w-4 h-4 text-white/30 group-hover:text-red-400 transition-colors" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const NODE_COLORS: Record<number, { bg: string; border: string; text: string }> = {
  0: { bg: "#1a0533", border: "#8b5cf6", text: "#c4b5fd" },
  1: { bg: "#0c1f3d", border: "#3b82f6", text: "#93c5fd" },
  2: { bg: "#0c2d2d", border: "#14b8a6", text: "#5eead4" },
  3: { bg: "#2d0c1f", border: "#ec4899", text: "#f9a8d4" },
};

function buildNodesAndEdges(graphNodes: GraphNode[]) {
  const levelCounts: Record<number, number> = {};
  const levelIndex: Record<number, number> = {};
  graphNodes.forEach((n) => { levelCounts[n.depth] = (levelCounts[n.depth] || 0) + 1; });
  const nodes: Node[] = graphNodes.map((n) => {
    levelIndex[n.depth] = (levelIndex[n.depth] || 0);
    const count = levelCounts[n.depth];
    const idx = levelIndex[n.depth];
    levelIndex[n.depth]++;
    const x = idx * 220 - ((count - 1) * 220) / 2;
    const y = n.depth * 160;
    const colors = NODE_COLORS[Math.min(n.depth, 3)];
    return {
      id: n.id, position: { x, y }, data: { label: n.label },
      style: {
        background: colors.bg, border: `2px solid ${colors.border}`,
        borderRadius: 12, color: colors.text, fontSize: 13, fontWeight: 500,
        padding: "10px 16px", minWidth: 160, textAlign: "center" as const,
        boxShadow: `0 0 12px ${colors.border}40`,
      },
    };
  });
  const edges: Edge[] = graphNodes.filter((n) => n.parentId !== null).map((n) => ({
    id: `${n.parentId}-${n.id}`, source: n.parentId!, target: n.id,
    animated: true, style: { stroke: "#8b5cf6", strokeWidth: 2 },
  }));
  return { nodes, edges };
}

function ConceptGraph({ graphNodes, onClose, onNodeClick }: {
  graphNodes: GraphNode[];
  onClose: () => void;
  onNodeClick: (label: string) => void;
}) {
  const { nodes: initialNodes, edges: initialEdges } = buildNodesAndEdges(graphNodes);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    const { nodes: n, edges: e } = buildNodesAndEdges(graphNodes);
    setNodes(n);
    setEdges(e);
  }, [graphNodes]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-5xl mx-4 h-[80vh] bg-[#0d0d14] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-purple-500" />
            <h2 className="text-white font-semibold">Concept Graph</h2>
            <span className="text-xs text-white/40 bg-white/5 px-2 py-1 rounded-full">{graphNodes.length} nodes</span>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-xs text-white/30">Click a node to explore it</p>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 transition-colors">
              <X className="w-5 h-5 text-white/60" />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-4 px-6 py-2 border-b border-white/5">
          {Object.entries(NODE_COLORS).map(([depth, colors]) => (
            <div key={depth} className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-full" style={{ background: colors.border }} />
              <span className="text-xs text-white/40">{depth === "0" ? "Root" : `Level ${depth}`}</span>
            </div>
          ))}
        </div>
        <div className="flex-1 relative">
          {graphNodes.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <div className="text-4xl mb-3">🌱</div>
                <p className="text-white/40 text-sm">Ask a question and explore concepts</p>
              </div>
            </div>
          ) : (
            <ReactFlow nodes={nodes} edges={edges}
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
              onNodeClick={(_, node) => setSelectedNode(node)}
              fitView fitViewOptions={{ padding: 0.3 }}
              proOptions={{ hideAttribution: true }}>
              <Background color="#ffffff10" gap={24} />
              <Controls style={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8 }} />
              <MiniMap style={{ background: "#0d0d14", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8 }} nodeColor="#8b5cf6" />
            </ReactFlow>
          )}
          {selectedNode && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10
              bg-[#13131a] border border-purple-500/40 rounded-2xl p-4 shadow-2xl flex items-center gap-4 min-w-72">
              <div className="flex-1">
                <p className="text-xs text-white/40 uppercase tracking-wider mb-1">Selected concept</p>
                <p className="text-white font-semibold">{selectedNode.data.label as string}</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => { onNodeClick(selectedNode.data.label as string); setSelectedNode(null); }}
                  className="px-4 py-2 rounded-full text-sm font-medium text-white bg-gradient-to-r from-purple-500 to-blue-500 hover:scale-105 transition-all duration-150">
                  Explore
                </button>
                <button onClick={() => setSelectedNode(null)} className="p-2 rounded-lg hover:bg-white/10 transition-colors">
                  <X className="w-4 h-4 text-white/40" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const getDepthColor = (depth: number) => {
  const c = ["border-purple-500","border-blue-500","border-teal-500","border-pink-500"];
  return c[Math.min(depth - 1, c.length - 1)];
};

const getDepthBgColor = (depth: number) => {
  const c = ["bg-purple-500/20 text-purple-300","bg-blue-500/20 text-blue-300","bg-teal-500/20 text-teal-300","bg-pink-500/20 text-pink-300"];
  return c[Math.min(depth - 1, c.length - 1)];
};

function AuroraBackground({ isDarkMode }: { isDarkMode: boolean }) {
  if (!isDarkMode) return null;
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none">
      <div className="absolute -top-1/2 -left-1/2 w-full h-full rounded-full blur-3xl opacity-20 animate-aurora"
        style={{ background: "radial-gradient(circle, #8b5cf6 0%, transparent 70%)" }} />
      <div className="absolute -bottom-1/2 -right-1/2 w-full h-full rounded-full blur-3xl opacity-20 animate-aurora"
        style={{ background: "radial-gradient(circle, #3b82f6 0%, transparent 70%)", animationDelay: "-5s" }} />
      <div className="absolute top-1/4 right-1/4 w-3/4 h-3/4 rounded-full blur-3xl opacity-15 animate-aurora"
        style={{ background: "radial-gradient(circle, #ec4899 0%, transparent 70%)", animationDelay: "-10s" }} />
    </div>
  );
}

function Shimmer({ className = "" }: { className?: string }) {
  return <div className={`rounded-lg bg-white/5 animate-shimmer ${className}`} />;
}

function LoadingState() {
  return (
    <div className="animate-fade-in-up">
      <div className="backdrop-blur-xl bg-white/5 border border-white/10 rounded-2xl p-6 shadow-xl">
        <Shimmer className="w-16 h-4 mb-4" />
        <Shimmer className="w-full h-4 mb-2" />
        <Shimmer className="w-3/4 h-4 mb-2" />
        <Shimmer className="w-5/6 h-4 mb-6" />
        <div className="flex flex-wrap gap-2">
          <Shimmer className="w-24 h-8 rounded-full" />
          <Shimmer className="w-28 h-8 rounded-full" />
          <Shimmer className="w-20 h-8 rounded-full" />
        </div>
      </div>
    </div>
  );
}

function ConceptChip({ concept, onClick, isNew = false, isDarkMode = true }: {
  concept: string; onClick: () => void; isNew?: boolean; isDarkMode?: boolean;
}) {
  return (
    <button onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full hover:scale-105 transition-all duration-150 cursor-pointer
        ${isNew ? "animate-pulse-once" : ""}
        ${isDarkMode
          ? "bg-purple-500/20 border border-purple-500/40 text-purple-300 hover:bg-purple-500/30 hover:border-purple-400"
          : "bg-purple-100 border border-purple-300 text-purple-700 hover:bg-purple-200 hover:border-purple-400"
        }`}>
      <Sparkles className="w-3.5 h-3.5" />
      <span className="text-sm font-medium">{concept}</span>
    </button>
  );
}

function TranslateBar({ onTranslate, isDarkMode }: {
  onTranslate: (lang: string) => void; isDarkMode: boolean;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap pt-3 mt-2 border-t border-white/10">
      <span className={`text-xs ${isDarkMode ? "text-white/30" : "text-gray-400"}`}>Translate to:</span>
      {LANGUAGES.map((lang) => (
        <button key={lang.code} onClick={() => onTranslate(lang.code)}
          className={`px-3 py-1 rounded-full text-xs font-medium transition-all
            ${isDarkMode
              ? "bg-white/10 text-white/60 hover:bg-purple-500/20 hover:text-purple-300 border border-white/10"
              : "bg-gray-100 text-gray-500 hover:bg-purple-100 hover:text-purple-700 border border-gray-200"
            }`}>
          {lang.full}
        </button>
      ))}
    </div>
  );
}

function AnswerCard({ result, onConceptClick, onTranslate, onVoiceSearch, onWordDoubleClick, onStar, isStarred, language, isNew = false, isDarkMode = true }: {
  result: Result;
  onConceptClick: (concept: string) => void;
  onTranslate: (lang: string) => void;
  onVoiceSearch: (text: string) => void;
  onWordDoubleClick: (word: string, x: number, y: number) => void;
  onStar: () => void;
  isStarred: boolean;
  language: Language;
  isNew?: boolean;
  isDarkMode?: boolean;
}) {
  return (
    <div className={`backdrop-blur-xl rounded-2xl p-6 shadow-xl relative overflow-hidden
      ${isNew ? "animate-fade-in-up" : ""}
      ${isDarkMode ? "bg-white/5 border border-white/10" : "bg-white border border-gray-200"}`}>
      <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-purple-500 via-blue-500 to-pink-500" />
      <div className="pl-4">
        <div className="flex items-center justify-between mb-3">
          <p className={`text-xs uppercase tracking-wider font-medium ${isDarkMode ? "text-white/40" : "text-gray-500"}`}>Answer</p>
          <div className="flex items-center gap-1">
            <MicButton onResult={onVoiceSearch} language={language} isDarkMode={isDarkMode} />
            <SpeakerButton text={result.answer} isDarkMode={isDarkMode} />
            <button onClick={onStar} title={isStarred ? "Unstar" : "Star this question"}
              className={`p-2 rounded-lg transition-all duration-150
                ${isStarred
                  ? "text-amber-400 bg-amber-400/20"
                  : isDarkMode ? "text-white/40 hover:text-amber-400 hover:bg-amber-400/10" : "text-gray-400 hover:text-amber-500"
                }`}>
              <svg className="w-4 h-4" fill={isStarred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
            </button>
          </div>
        </div>
        <p className={`text-xs mb-2 ${isDarkMode ? "text-white/20" : "text-gray-300"}`}>Tip: double-click any word to explain it</p>
        <SelectableText text={result.answer} onWordDoubleClick={onWordDoubleClick}
          className={`text-base leading-relaxed mb-6 ${isDarkMode ? "text-white" : "text-gray-800"}`} />
        <div className="flex flex-wrap gap-2 mb-2">
          {result?.concepts && result.concepts.map((concept) => (
            <ConceptChip key={concept} concept={concept} onClick={() => onConceptClick(concept)} isDarkMode={isDarkMode} />
          ))}
        </div>
        <TranslateBar onTranslate={onTranslate} isDarkMode={isDarkMode} />
      </div>
    </div>
  );
}

function Breadcrumb({ items, onNavigate }: {
  items: string[]; onNavigate: (index: number) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex items-center flex-wrap gap-2 text-sm animate-fade-in-up">
      <button onClick={() => onNavigate(-1)}
        className="flex items-center gap-1 text-purple-400/70 hover:text-purple-300 hover:underline transition-colors">
        <Home className="w-3.5 h-3.5" /><span>Home</span>
      </button>
      {items.map((item, index) => (
        <div key={index} className="flex items-center gap-2">
          <ChevronRight className="w-4 h-4 text-white/30" />
          {index === items.length - 1
            ? <span className="text-white font-medium">{item}</span>
            : <button onClick={() => onNavigate(index)}
                className="text-purple-400/70 hover:text-purple-300 hover:underline transition-colors">{item}</button>
          }
        </div>
      ))}
    </div>
  );
}

function ExplorationCard({ exploration, index, onConceptClick, onToggle, onDelete, onTranslate, onVoiceSearch, onWordDoubleClick, onStar, onLevelClick, isStarred, language, isNew = false }: {
  exploration: Exploration; index: number;
  onConceptClick: (concept: string) => void;
  onToggle: () => void;
  onDelete: (index: number) => void;
  onTranslate: (exploration: Exploration, targetLanguage: string) => void;
  onVoiceSearch: (text: string) => void;
  onWordDoubleClick: (word: string, x: number, y: number) => void;
  onStar: () => void;
  onLevelClick: (level: string, index: number) => void;
  isStarred: boolean;
  language: Language;
  isNew?: boolean;
}) {
  const depthColor = getDepthColor(exploration.depth);
  const depthBgColor = getDepthBgColor(exploration.depth);

  return (
    <div className={`backdrop-blur-xl bg-white/5 border border-white/10 rounded-2xl shadow-xl relative overflow-hidden ${isNew ? "animate-fade-in-up" : ""}`}
      style={{ marginLeft: `${(exploration.depth - 1) * 16}px` }}>
      <div className={`absolute left-0 top-0 bottom-0 w-[3px] ${depthColor.replace("border-", "bg-")}`} />
      <div className="p-6 pl-7">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${depthBgColor}`}>Level {exploration.depth}</span>
            <h3 className="text-white font-semibold text-lg">{exploration.concept}</h3>
          </div>
          <div className="flex items-center gap-1">
            <MicButton onResult={onVoiceSearch} language={language} isDarkMode={true} />
            <SpeakerButton text={exploration.explanation} isDarkMode={true} />
            <button onClick={onStar} title={isStarred ? "Unstar" : "Star this concept"}
              className={`p-2 rounded-lg transition-all duration-150
                ${isStarred ? "text-amber-400 bg-amber-400/20" : "text-white/40 hover:text-amber-400 hover:bg-amber-400/10"}`}>
              <svg className="w-4 h-4" fill={isStarred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
            </button>
            <button onClick={() => onDelete(index)} className="p-2 rounded-lg hover:bg-red-500/20 transition-colors group" title="Delete">
              <Trash2 className="w-4 h-4 text-white/40 group-hover:text-red-400 transition-colors" />
            </button>
            <button onClick={onToggle} className="p-2 rounded-lg hover:bg-white/10 transition-colors">
              {exploration.collapsed ? <ChevronDown className="w-5 h-5 text-white/60" /> : <ChevronUp className="w-5 h-5 text-white/60" />}
            </button>
          </div>
        </div>
        {!exploration.collapsed && (
          <div className="animate-fade-in-up">
            <SelectableText text={exploration.explanation} onWordDoubleClick={onWordDoubleClick}
              className="text-white/80 text-base leading-relaxed mb-4" />
            <div className="flex flex-wrap gap-2 mb-2">
              {exploration.concepts.map((concept) => (
                <ConceptChip key={concept} concept={concept} onClick={() => onConceptClick(concept)} isNew={isNew} />
              ))}
            </div>
            <TranslateBar onTranslate={(lang) => onTranslate(exploration, lang)} isDarkMode={true} />
            {exploration.learningLevels.length > 0 && (
              <div className="mt-4">
                <LearningTracker
                  levels={exploration.learningLevels}
                  currentLevel={exploration.currentLevel}
                  onLevelClick={onLevelClick}
                  isDarkMode={true}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RecycleBinModal({ bin, onRestore, onPermanentDelete, onClose, isDarkMode }: {
  bin: HistoryItem[]; onRestore: (item: HistoryItem) => void;
  onPermanentDelete: (id: number) => void; onClose: () => void; isDarkMode: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className={`w-full max-w-md mx-4 rounded-2xl p-6 shadow-2xl ${
        isDarkMode ? "bg-[#13131a] border border-white/10" : "bg-white border border-gray-200"}`}>
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Trash2 className={`w-5 h-5 ${isDarkMode ? "text-red-400" : "text-red-500"}`} />
            <h2 className={`font-semibold text-lg ${isDarkMode ? "text-white" : "text-gray-900"}`}>Recycle Bin</h2>
          </div>
          <button onClick={onClose} className={`p-2 rounded-lg transition-colors ${isDarkMode ? "hover:bg-white/10" : "hover:bg-gray-100"}`}>
            <X className={`w-5 h-5 ${isDarkMode ? "text-white/60" : "text-gray-500"}`} />
          </button>
        </div>
        {bin.length === 0 ? (
          <p className={`text-center py-10 text-sm ${isDarkMode ? "text-white/40" : "text-gray-400"}`}>Recycle bin is empty</p>
        ) : (
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {bin.map((item) => (
              <div key={item.id} className={`p-4 rounded-xl border flex items-center justify-between gap-3 ${
                isDarkMode ? "bg-white/5 border-white/10" : "bg-gray-50 border-gray-200"}`}>
                <p className={`text-sm truncate flex-1 ${isDarkMode ? "text-white/70" : "text-gray-700"}`}>{item.question}</p>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => onRestore(item)} className="p-1.5 rounded-lg hover:bg-green-500/20 transition-colors group" title="Restore">
                    <RotateCcw className="w-4 h-4 text-white/40 group-hover:text-green-400 transition-colors" />
                  </button>
                  <button onClick={() => onPermanentDelete(item.id)} className="p-1.5 rounded-lg hover:bg-red-500/20 transition-colors group" title="Delete permanently">
                    <X className="w-4 h-4 text-white/40 group-hover:text-red-400 transition-colors" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {bin.length > 0 && (
          <button onClick={() => bin.forEach((item) => onPermanentDelete(item.id))}
            className="mt-4 w-full py-2.5 rounded-xl text-sm font-medium text-red-400 border border-red-500/30 hover:bg-red-500/10 transition-colors">
            Empty bin
          </button>
        )}
      </div>
    </div>
  );
}

function HistorySidebar({ history, onSelectHistory, onDeleteHistory, onClearAll, onOpenBin, binCount, isDarkMode }: {
  history: HistoryItem[]; onSelectHistory: (item: HistoryItem) => void;
  onDeleteHistory: (id: number) => void; onClearAll: () => void;
  onOpenBin: () => void; binCount: number; isDarkMode: boolean;
}) {
  return (
    <div className={`h-full rounded-2xl p-5 ${
      isDarkMode ? "backdrop-blur-xl bg-white/5 border border-white/10" : "bg-white/80 border border-gray-200 shadow-lg"}`}>
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <History className={`w-5 h-5 ${isDarkMode ? "text-purple-400" : "text-purple-600"}`} />
          <h2 className={`font-semibold ${isDarkMode ? "text-white" : "text-gray-900"}`}>Previous Questions</h2>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onOpenBin} className="relative p-2 rounded-lg hover:bg-white/10 transition-colors group" title="Recycle bin">
            <Trash2 className={`w-4 h-4 transition-colors ${isDarkMode ? "text-white/40 group-hover:text-red-400" : "text-gray-400 group-hover:text-red-500"}`} />
            {binCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">{binCount}</span>
            )}
          </button>
          {history.length > 0 && (
            <button onClick={onClearAll} className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${
              isDarkMode ? "text-white/40 hover:text-red-400 hover:bg-red-500/10" : "text-gray-400 hover:text-red-500 hover:bg-red-50"}`}>
              Clear all
            </button>
          )}
        </div>
      </div>
      <div className="space-y-3 overflow-y-auto max-h-[calc(100vh-200px)]">
        {history.length === 0 ? (
          <p className={`text-center text-sm py-8 ${isDarkMode ? "text-white/40" : "text-gray-400"}`}>Your questions will appear here</p>
        ) : (
          history.map((item) => (
            <div key={item.id} className={`flex items-center gap-2 p-4 rounded-xl transition-all duration-150 ${
              isDarkMode
                ? "backdrop-blur-xl bg-white/5 border border-white/10 hover:bg-white/10 hover:border-white/20"
                : "bg-white border border-gray-200 hover:bg-purple-50 hover:border-purple-200 shadow-sm"}`}>
              <button onClick={() => onSelectHistory(item)} className="flex-1 text-left">
                <p className={`text-sm truncate ${isDarkMode ? "text-white/80" : "text-gray-700"}`}>{item.question}</p>
              </button>
              <button onClick={() => onDeleteHistory(item.id)} className="shrink-0 p-1.5 rounded-lg hover:bg-red-500/20 transition-colors group" title="Delete">
                <Trash2 className="w-3.5 h-3.5 text-white/30 group-hover:text-red-400 transition-colors" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function RUEPage() {
  const [question, setQuestion]                       = useState("");
  const [isLoading, setIsLoading]                     = useState(false);
  const [result, setResult]                           = useState<Result | null>(null);
  const [explorations, setExplorations]               = useState<Exploration[]>([]);
  const [history, setHistory]                         = useState<HistoryItem[]>([]);
  const [recycleBin, setRecycleBin]                   = useState<HistoryItem[]>([]);
  const [isDarkMode, setIsDarkMode]                   = useState(true);
  const [breadcrumb, setBreadcrumb]                   = useState<string[]>([]);
  const [isNewResult, setIsNewResult]                 = useState(false);
  const [newExplorationIndex, setNewExplorationIndex] = useState<number | null>(null);
  const [showBin, setShowBin]                         = useState(false);
  const [idCounter, setIdCounter]                     = useState(0);
  const [language, setLanguage]                       = useState<Language>('english');
  const [user, setUser]                               = useState<User | null>(null);
  const [showProfile, setShowProfile]                 = useState(false);
  const [wordTooltip, setWordTooltip]                 = useState<WordTooltip | null>(null);
  const [starred, setStarred]                         = useState<StarredItem[]>([]);
  const [showStarred, setShowStarred]                 = useState(false);
  const [showGraph, setShowGraph]                     = useState(false);
  const [graphNodes, setGraphNodes]                   = useState<GraphNode[]>([]);
  const graphIdRef                                    = useRef(0);
  const router                                        = useRouter();

  useEffect(() => {
    if (isDarkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  }, [isDarkMode]);

  useEffect(() => { stopSpeech(); }, [question]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user);
      if (!data.user) router.push('/login');
    });
    supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (!session?.user) router.push('/login');
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    supabase.from('starred').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
      .then(({ data }) => {
        if (data) setStarred(data.map((s: any) => ({ id: s.id, question: s.question, answer: s.answer, concepts: s.concepts })));
      });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase.from('histories').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20)
      .then(({ data }) => {
        if (data) setHistory(data.map((h: any) => ({ id: h.id, question: h.question, answer: h.answer, concepts: h.concepts })));
      });
  }, [user]);

  const handleWordDoubleClick = useCallback(async (word: string, x: number, y: number) => {
    if (!word || word.length < 2) return;
    setWordTooltip({ word, explanation: '', concepts: [], x, y, loading: true });
    try {
      const response = await fetch("http://localhost:3001/api/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ concept: word, context: result?.answer || question, language }),
      });
      const data = await response.json();
      setWordTooltip((prev) => prev ? { ...prev, explanation: data.explanation || "Could not explain this word.", concepts: data.concepts || [], loading: false } : null);
    } catch {
      setWordTooltip((prev) => prev ? { ...prev, explanation: "Could not explain this word right now.", concepts: [], loading: false } : null);
    }
  }, [result, question, language]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || isLoading) return;
    stopSpeech();
    setWordTooltip(null);
    setIsLoading(true);
    setResult(null);
    setExplorations([]);
    setBreadcrumb([]);
    setIsNewResult(false);
    try {
      const response = await fetch("http://localhost:3001/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, language }),
      });
      const data = await response.json();
      setResult({ answer: data.answer, concepts: data.concepts });
      setIsNewResult(true);
      const newId = idCounter + 1;
      setIdCounter(newId);
      graphIdRef.current = 0;
      const rootId = `node-${graphIdRef.current++}`;
      setGraphNodes([{ id: rootId, label: question, parentId: null, depth: 0 }]);
      setHistory((prev) => [{ id: newId, question, answer: data.answer, concepts: data.concepts }, ...prev]);
      if (user) {
        supabase.from('histories').insert({ user_id: user.id, question, answer: data.answer, concepts: data.concepts });
      }
      setTimeout(() => setIsNewResult(false), 600);
    } catch (err) {
      console.error("Failed to fetch answer:", err);
    }
    setIsLoading(false);
  };

  const handleVoiceInput = (text: string) => {
    setQuestion(text);
    setTimeout(() => {
      document.getElementById('ask-form')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }, 100);
  };

  const handleVoiceExplore = (text: string, fromDepth: number) => {
    handleConceptClick(text, fromDepth);
  };

  const handleConceptClick = async (concept: string, fromDepth: number = 0) => {
    setWordTooltip(null);
    setIsLoading(true);
    setNewExplorationIndex(null);

    try {
      const [explainRes, prereqRes] = await Promise.all([
        fetch("http://localhost:3001/api/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ concept, context: result?.answer || "", language }),
        }),
        fetch("http://localhost:3001/api/prerequisites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ concept, language }),
        }),
      ]);

      const explainData = await explainRes.json();
      const prereqData = await prereqRes.json();
      const levels = prereqData.levels || [];
      const currentLevel = levels.length > 0 ? levels.length - 1 : 0;

      const newExploration: Exploration = {
        concept,
        explanation: explainData.explanation,
        concepts: explainData.concepts,
        depth: fromDepth + 1,
        collapsed: false,
        learningLevels: levels,
        currentLevel,
      };

      setExplorations((prev) => [...prev, newExploration]);
      setNewExplorationIndex(explorations.length);
      setBreadcrumb((prev) => [...prev, concept]);

      // Add to graph
      setGraphNodes((prev) => {
        const parentNode = [...prev].reverse().find((n) => n.depth === fromDepth);
        const parentId = parentNode ? parentNode.id : (prev[0]?.id ?? null);
        const newId = `node-${graphIdRef.current++}`;
        return [...prev, { id: newId, label: concept, parentId, depth: fromDepth + 1 }];
      });

      setTimeout(() => setNewExplorationIndex(null), 600);
    } catch (err) {
      console.error("Failed to explain concept:", err);
    }
    setIsLoading(false);
  };

  const handleToggleExploration = (index: number) => {
    setExplorations((prev) => prev.map((exp, i) => i === index ? { ...exp, collapsed: !exp.collapsed } : exp));
  };

  const handleDeleteExploration = (index: number) => {
    setExplorations((prev) => prev.filter((_, i) => i !== index));
    setBreadcrumb((prev) => prev.filter((_, i) => i !== index));
  };

  const handleTranslateExploration = async (exploration: Exploration, targetLanguage: string) => {
    try {
      const r = await fetch('http://localhost:3001/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: exploration.explanation, concepts: exploration.concepts, targetLanguage })
      });
      const d = await r.json();
      setExplorations((prev) =>
        prev.map((exp) =>
          exp.concept === exploration.concept && exp.depth === exploration.depth
            ? { ...exp, explanation: d.translated || exp.explanation, concepts: d.concepts || exp.concepts }
            : exp
        )
      );
    } catch (err) {
      console.error('Translation failed:', err);
    }
  };

  const handleTranslateAnswer = async (targetLanguage: string) => {
    if (!result) return;
    try {
      const r = await fetch('http://localhost:3001/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: result.answer, concepts: result.concepts, targetLanguage })
      });
      const d = await r.json();
      setResult((prev) => prev ? { ...prev, answer: d.translated || prev.answer, concepts: d.concepts || prev.concepts } : prev);
    } catch (err) {
      console.error('Translation failed:', err);
    }
  };

  const handleStarQuestion = async () => {
    if (!result || !user) return;
    const already = starred.find((s) => s.question === question);
    if (already) {
      await supabase.from('starred').delete().eq('id', already.id);
      setStarred((prev) => prev.filter((s) => s.id !== already.id));
    } else {
      const { data } = await supabase.from('starred').insert({
        user_id: user.id, question, answer: result.answer, concepts: result.concepts,
      }).select().single();
      if (data) setStarred((prev) => [{ id: data.id, question, answer: result.answer, concepts: result.concepts }, ...prev]);
    }
  };

  const handleStarExploration = async (exploration: Exploration) => {
    if (!user) return;
    const already = starred.find((s) => s.question === exploration.concept);
    if (already) {
      await supabase.from('starred').delete().eq('id', already.id);
      setStarred((prev) => prev.filter((s) => s.id !== already.id));
    } else {
      const { data } = await supabase.from('starred').insert({
        user_id: user.id, question: exploration.concept, answer: exploration.explanation, concepts: exploration.concepts,
      }).select().single();
      if (data) setStarred((prev) => [{ id: data.id, question: exploration.concept, answer: exploration.explanation, concepts: exploration.concepts }, ...prev]);
    }
  };

  const isStarred = starred.some((s) => s.question === question);

  const handleDeleteHistory = (id: number) => {
    const item = history.find((h) => h.id === id);
    if (item) {
      setRecycleBin((prev) => [item, ...prev]);
      setHistory((prev) => prev.filter((h) => h.id !== id));
    }
  };

  const handleClearAll = () => {
    setRecycleBin((prev) => [...history, ...prev]);
    setHistory([]);
  };

  const handleRestore = (item: HistoryItem) => {
    setHistory((prev) => [item, ...prev]);
    setRecycleBin((prev) => prev.filter((b) => b.id !== item.id));
  };

  const handlePermanentDelete = (id: number) => {
    setRecycleBin((prev) => prev.filter((b) => b.id !== id));
  };

  const handleBreadcrumbNavigate = (index: number) => {
    if (index === -1) { setExplorations([]); setBreadcrumb([]); }
    else {
      setExplorations((prev) => prev.slice(0, index + 1));
      setBreadcrumb((prev) => prev.slice(0, index + 1));
    }
  };

  const handleSelectHistory = (item: HistoryItem) => {
    setQuestion(item.question);
    setResult({ answer: item.answer, concepts: item.concepts });
    setExplorations([]);
    setBreadcrumb([]);
    setIsNewResult(true);
    setTimeout(() => setIsNewResult(false), 600);
  };

  const bgColor = isDarkMode ? "bg-[#0a0a0f]" : "bg-[#f8f7ff]";
  const mutedTextColor = isDarkMode ? "text-white/50" : "text-gray-500";

  return (
    <div className={`min-h-screen ${bgColor} transition-colors duration-300`}>
      <AuroraBackground isDarkMode={isDarkMode} />

      {showStarred && (
        <StarredPanel
          starred={starred}
          onSelect={(item) => { setQuestion(item.question); setResult({ answer: item.answer, concepts: item.concepts }); setExplorations([]); setBreadcrumb([]); }}
          onRemove={async (id) => { await supabase.from('starred').delete().eq('id', id); setStarred((prev) => prev.filter((s) => s.id !== id)); }}
          onClose={() => setShowStarred(false)}
          isDarkMode={isDarkMode}
        />
      )}

      {showGraph && (
        <ConceptGraph
          graphNodes={graphNodes}
          onClose={() => setShowGraph(false)}
          onNodeClick={(label) => { setShowGraph(false); handleConceptClick(label, 0); }}
        />
      )}

      {wordTooltip && (
        <WordTooltipPopup
          tooltip={wordTooltip}
          onConceptClick={(concept) => handleConceptClick(concept, 0)}
          onClose={() => setWordTooltip(null)}
          isDarkMode={isDarkMode}
        />
      )}

      {showBin && (
        <RecycleBinModal bin={recycleBin} onRestore={handleRestore}
          onPermanentDelete={handlePermanentDelete}
          onClose={() => setShowBin(false)} isDarkMode={isDarkMode} />
      )}

      {user && (
        <div className="fixed top-6 left-6 z-50 flex items-center gap-3">
          <button onClick={() => setShowProfile(!showProfile)}
            className="flex items-center gap-2 px-4 py-2 rounded-full backdrop-blur-xl bg-white/10 border border-white/20 hover:bg-white/20 transition-all duration-300">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center text-white text-xs font-bold">
              {user.user_metadata?.full_name?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase()}
            </div>
            <span className="text-white/80 text-sm font-medium max-w-32 truncate">
              {user.user_metadata?.full_name || user.email}
            </span>
          </button>
          {showProfile && (
            <div className="absolute top-14 left-0 w-64 backdrop-blur-xl bg-[#13131a] border border-white/10 rounded-2xl p-4 shadow-2xl">
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-white/10">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center text-white text-lg font-bold">
                  {user.user_metadata?.full_name?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase()}
                </div>
                <div>
                  <p className="text-white font-medium text-sm">{user.user_metadata?.full_name || "User"}</p>
                  <p className="text-white/40 text-xs truncate">{user.email}</p>
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-white/50 text-xs">Questions asked</span>
                  <span className="text-purple-400 text-xs font-medium">{history.length}</span>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-white/50 text-xs">Concepts explored</span>
                  <span className="text-blue-400 text-xs font-medium">{explorations.length}</span>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-white/50 text-xs">Starred items</span>
                  <span className="text-amber-400 text-xs font-medium">{starred.length}</span>
                </div>
              </div>
              <button
                onClick={async () => {
                  await supabase.auth.signOut();
                  setUser(null); setHistory([]); setResult(null); setExplorations([]); setShowProfile(false);
                  router.push('/login');
                }}
                className="mt-4 w-full py-2 rounded-xl text-sm font-medium text-red-400 border border-red-500/30 hover:bg-red-500/10 transition-colors">
                Sign Out
              </button>
            </div>
          )}
        </div>
      )}

      <button onClick={() => setIsDarkMode(!isDarkMode)}
        className={`fixed top-6 right-6 z-50 p-3 rounded-full transition-all duration-300 ${
          isDarkMode ? "backdrop-blur-xl bg-white/10 border border-white/20 hover:bg-white/20" : "bg-white border border-gray-200 shadow-lg hover:bg-gray-50"}`}>
        {isDarkMode ? <Sun className="w-5 h-5 text-yellow-400" /> : <Moon className="w-5 h-5 text-purple-600" />}
      </button>

      <div className="relative z-10 px-4 py-8 md:px-8 lg:px-12">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col lg:flex-row gap-8">

            <div className="w-full lg:w-[60%] space-y-6">
              <div className="text-center mb-10">
                <h1 className="text-4xl md:text-5xl font-bold mb-4 bg-gradient-to-r from-purple-500 via-blue-500 to-purple-500 bg-clip-text text-transparent">
                  Recursive Understanding Engine
                </h1>
                <p className={`text-lg ${mutedTextColor}`}>Ask anything. Click concepts to go deeper.</p>
              </div>

              <div className="flex justify-end gap-2 mb-2">
                <button onClick={() => setShowStarred(true)}
                  className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-all duration-150">
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                  </svg>
                  Starred ({starred.length})
                </button>
                {graphNodes.length > 0 && (
                  <button onClick={() => setShowGraph(true)}
                    className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium bg-gradient-to-r from-purple-500/20 to-blue-500/20 border border-purple-500/40 text-purple-300 hover:from-purple-500/30 hover:to-blue-500/30 transition-all duration-150">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <circle cx="12" cy="5" r="2" strokeWidth="2"/>
                      <circle cx="5" cy="19" r="2" strokeWidth="2"/>
                      <circle cx="19" cy="19" r="2" strokeWidth="2"/>
                      <line x1="12" y1="7" x2="5" y2="17" strokeWidth="2"/>
                      <line x1="12" y1="7" x2="19" y2="17" strokeWidth="2"/>
                    </svg>
                    Graph ({graphNodes.length})
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center gap-2 mb-6">
                {LANGUAGES.map((lang) => (
                  <button key={lang.code} onClick={() => setLanguage(lang.code)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all duration-150
                      ${language === lang.code
                        ? 'bg-gradient-to-r from-purple-500 to-blue-500 text-white shadow-lg scale-105'
                        : isDarkMode ? 'bg-white/10 text-white/60 hover:bg-white/20 hover:text-white' : 'bg-gray-100 text-gray-500 hover:bg-purple-100 hover:text-purple-700'
                      }`}>
                    {lang.full}
                  </button>
                ))}
              </div>

              <form id="ask-form" onSubmit={handleSubmit} className="mb-8">
                <div className={`relative flex items-center rounded-full overflow-hidden
                  ${isDarkMode
                    ? "backdrop-blur-xl bg-white/5 border border-white/10 focus-within:border-purple-500/50 focus-within:shadow-[0_0_30px_rgba(139,92,246,0.2)]"
                    : "bg-white border border-gray-200 shadow-lg focus-within:border-purple-400 focus-within:shadow-[0_0_30px_rgba(139,92,246,0.15)]"
                  } transition-all duration-300`}>
                  <Search className={`absolute left-5 w-5 h-5 ${isDarkMode ? "text-white/40" : "text-gray-400"}`} />
                  <input type="text" value={question} onChange={(e) => setQuestion(e.target.value)}
                    placeholder="What do you want to understand today?"
                    disabled={isLoading}
                    className={`w-full py-4 pl-14 pr-36 bg-transparent outline-none text-base
                      ${isDarkMode ? "text-white placeholder:text-white/40" : "text-gray-900 placeholder:text-gray-400"}
                      disabled:opacity-50`} />
                  <div className="absolute right-20 flex items-center">
                    <MicButton onResult={handleVoiceInput} language={language} isDarkMode={isDarkMode} />
                  </div>
                  <button type="submit" disabled={isLoading || !question.trim()}
                    className="absolute right-2 px-6 py-2.5 rounded-full font-medium text-white bg-gradient-to-r from-purple-500 to-blue-500
                      hover:shadow-[0_0_20px_rgba(139,92,246,0.4)] hover:scale-105 active:scale-95 transition-all duration-150
                      disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 flex items-center gap-2">
                    {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /><span>Thinking...</span></> : <span>Ask</span>}
                  </button>
                </div>
              </form>

              {isLoading && !result && <LoadingState />}

              {result && (
                <AnswerCard
                  result={result}
                  onConceptClick={(concept) => handleConceptClick(concept, 0)}
                  onTranslate={handleTranslateAnswer}
                  onVoiceSearch={handleVoiceInput}
                  onWordDoubleClick={handleWordDoubleClick}
                  onStar={handleStarQuestion}
                  isStarred={isStarred}
                  language={language}
                  isNew={isNewResult}
                  isDarkMode={isDarkMode}
                />
              )}

              {breadcrumb.length > 0 && (
                <div className="py-2">
                  <Breadcrumb items={breadcrumb} onNavigate={handleBreadcrumbNavigate} />
                </div>
              )}

              <div className="space-y-4">
                {explorations.map((exploration, index) => (
                  <ExplorationCard
                    key={`${exploration.concept}-${index}`}
                    exploration={exploration}
                    index={index}
                    onConceptClick={(concept) => handleConceptClick(concept, exploration.depth)}
                    onToggle={() => handleToggleExploration(index)}
                    onDelete={handleDeleteExploration}
                    onTranslate={handleTranslateExploration}
                    onVoiceSearch={(text) => handleVoiceExplore(text, exploration.depth)}
                    onWordDoubleClick={handleWordDoubleClick}
                    onStar={() => handleStarExploration(exploration)}
                    onLevelClick={(level, idx) => handleConceptClick(level, idx)}
                    isStarred={starred.some((s) => s.question === exploration.concept)}
                    language={language}
                    isNew={newExplorationIndex === index}
                  />
                ))}
              </div>

              {isLoading && result && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-6 h-6 animate-spin text-purple-500" />
                  <span className={`ml-2 ${mutedTextColor}`}>Exploring concept...</span>
                </div>
              )}
            </div>

            <div className="w-full lg:w-[40%]">
              <div className="lg:sticky lg:top-8">
                <HistorySidebar
                  history={history}
                  onSelectHistory={handleSelectHistory}
                  onDeleteHistory={handleDeleteHistory}
                  onClearAll={handleClearAll}
                  onOpenBin={() => setShowBin(true)}
                  binCount={recycleBin.length}
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}