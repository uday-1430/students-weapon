'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  FileText,
  MessageSquare,
  Minimize2,
  Sparkles,
  Send,
  Download,
  PanelLeft,
  Search,
  SquarePen,
  Layers,
  Clock,
  SlidersHorizontal,
  Volume2,
  Square,
  Image as ImageIcon,
  Undo2,
  Trash2,
  Ruler,
  Bold,
  Eraser,
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const SIDEBAR_ITEMS = [
  { id: 'new-pdf', label: 'New PDF chat', icon: SquarePen, isUpload: true },
  { id: 'insights', label: 'Topics & Summary', icon: Layers },
  { id: 'qa', label: 'Q&A (Easy Mode)', icon: MessageSquare },
  { id: 'screenshot', label: 'Edit Screenshot', icon: ImageIcon },
  { id: 'compress', label: 'Compress PDF', icon: Minimize2 },
  { id: 'predict', label: 'Predict Exam', icon: Clock },
];

const LANGUAGES = [
  { label: 'English', speechLang: 'en-IN' },
  { label: 'Hindi', speechLang: 'hi-IN' },
  { label: 'Kannada', speechLang: 'kn-IN' },
  { label: 'Tamil', speechLang: 'ta-IN' },
  { label: 'Telugu', speechLang: 'te-IN' },
  { label: 'Malayalam', speechLang: 'ml-IN' },
  { label: 'Marathi', speechLang: 'mr-IN' },
  { label: 'Bengali', speechLang: 'bn-IN' },
  { label: 'Spanish', speechLang: 'es-ES' },
];

const FONT_FAMILIES = {
  sans: 'Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", Times, serif',
  mono: '"JetBrains Mono", "Fira Code", Consolas, Monaco, monospace',
};

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((val) => Math.max(0, Math.min(255, val)).toString(16).padStart(2, '0'))
      .join('')
  );
}

function colorDistance(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

function estimateInitialFontSize(width, height) {
  const base = Math.round(Math.min(width, height) * 0.032);
  return Math.max(14, Math.min(36, base));
}

function analyzeTextRowAtPoint(ctx, canvas, x, y, fallbackFontSize) {
  const w = canvas.width;
  const h = canvas.height;
  const halfScanX = 160;
  const halfScanY = 34;

  const x0 = Math.max(0, x - halfScanX);
  const x1 = Math.min(w - 1, x + halfScanX);
  const y0 = Math.max(0, y - halfScanY);
  const y1 = Math.min(h - 1, y + halfScanY);

  const scanW = x1 - x0 + 1;
  const scanH = y1 - y0 + 1;
  if (scanW <= 4 || scanH <= 4) {
    return null;
  }

  const imgData = ctx.getImageData(x0, y0, scanW, scanH).data;
  const getPixel = (px, py) => {
    const idx = ((py - y0) * scanW + (px - x0)) * 4;
    return [imgData[idx], imgData[idx + 1], imgData[idx + 2]];
  };

  const bgSamples = [];
  for (let dx = -24; dx <= 24; dx += 6) {
    const sx = Math.max(x0, Math.min(x1, x + dx));
    for (const dy of [-26, -20, 20, 26]) {
      const sy = Math.max(y0, Math.min(y1, y + dy));
      bgSamples.push(getPixel(sx, sy));
    }
  }

  let bgRgb = bgSamples[0] || [255, 255, 255];
  let bestCount = -1;
  for (const cand of bgSamples) {
    let count = 0;
    for (const other of bgSamples) {
      if (colorDistance(cand, other) < 25) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      bgRgb = cand;
    }
  }

  const rowCounts = new Array(scanH).fill(0);
  let bestInkRgb = null;
  let bestInkDist = 75;

  for (let py = y0; py <= y1; py++) {
    let count = 0;
    for (let px = x0; px <= x1; px++) {
      const p = getPixel(px, py);
      const dist = colorDistance(p, bgRgb);
      if (dist > 65) {
        count++;
        if (Math.abs(px - x) <= 95 && dist > bestInkDist) {
          bestInkDist = dist;
          bestInkRgb = p;
        }
      }
    }
    rowCounts[py - y0] = count;
  }

  const clickLocalY = y - y0;
  const minRowPixels = 3;

  let seedLocalY = -1;
  for (let offset = 0; offset <= 14; offset++) {
    if (clickLocalY - offset >= 0 && rowCounts[clickLocalY - offset] >= minRowPixels) {
      seedLocalY = clickLocalY - offset;
      break;
    }
    if (clickLocalY + offset < scanH && rowCounts[clickLocalY + offset] >= minRowPixels) {
      seedLocalY = clickLocalY + offset;
      break;
    }
  }

  let detectedFontSize = fallbackFontSize;
  let rowCenterY = y;
  let detectedBold = false;

  if (seedLocalY !== -1) {
    let topLocal = seedLocalY;
    let bottomLocal = seedLocalY;
    while (topLocal > 0 && rowCounts[topLocal - 1] >= minRowPixels) {
      topLocal--;
    }
    while (bottomLocal < scanH - 1 && rowCounts[bottomLocal + 1] >= minRowPixels) {
      bottomLocal++;
    }

    const inkHeight = bottomLocal - topLocal + 1;
    if (inkHeight >= 7 && inkHeight <= 46) {
      detectedFontSize = Math.max(11, Math.min(54, Math.round(inkHeight / 0.72)));
      rowCenterY = y0 + (topLocal + bottomLocal) / 2;

      let totalInk = 0;
      for (let r = topLocal; r <= bottomLocal; r++) {
        totalInk += rowCounts[r];
      }
      const avgInkPerRow = totalInk / inkHeight;
      detectedBold = avgInkPerRow > scanW * 0.22;
    }
  }

  return {
    bgHex: rgbToHex(bgRgb[0], bgRgb[1], bgRgb[2]),
    inkHex: bestInkRgb ? rgbToHex(bestInkRgb[0], bestInkRgb[1], bestInkRgb[2]) : null,
    fontSize: detectedFontSize,
    rowCenterY,
    isBold: detectedBold,
  };
}

function drawTextPatchOnContext(
  ctx,
  { x, y, value, fontSize, isBold, fontFamilyKey, textColor, patchBgColor }
) {
  if (!value.trim()) return;
  const weight = isBold ? 600 : 500;
  const stack = FONT_FAMILIES[fontFamilyKey] || FONT_FAMILIES.sans;
  ctx.save();
  ctx.font = `${weight} ${fontSize}px ${stack}`;
  const measuredWidth = Math.max(ctx.measureText(value).width + 12, fontSize * 2.2);
  const boxHeight = Math.round(fontSize * 1.48);

  ctx.fillStyle = patchBgColor;
  ctx.fillRect(x, y, measuredWidth, boxHeight);

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x + 2, y + boxHeight / 2);
  ctx.restore();
}

export default function Home() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState('insights');
  const [searchQuery, setSearchQuery] = useState('');
  const [file, setFile] = useState(null);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(false);

  // Easy Topic Explain + Voice state
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [easyExplanation, setEasyExplanation] = useState('');
  const [explainingTopic, setExplainingTopic] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');
  const [generatingAudio, setGeneratingAudio] = useState(false);

  // Q&A state
  const [question, setQuestion] = useState('');
  const [simpleMode, setSimpleMode] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);

  // Screenshot editor state
  const [screenshotFile, setScreenshotFile] = useState(null);
  const [matchMode, setMatchMode] = useState(false);
  const [eraseMode, setEraseMode] = useState(false);
  const [isErasingDrag, setIsErasingDrag] = useState(false);
  const [matchedBadge, setMatchedBadge] = useState('');
  const [isBold, setIsBold] = useState(false);
  const [fontFamilyKey, setFontFamilyKey] = useState('sans');
  const [textColor, setTextColor] = useState('#3c4043');
  const [patchBgColor, setPatchBgColor] = useState('#ffffff');
  const [fontSize, setFontSize] = useState(22);
  const [canvasHistory, setCanvasHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [activeEditor, setActiveEditor] = useState(null); // { x, y, value }
  const canvasRef = useRef(null);
  const baseImageRef = useRef(null);
  const liveInputRef = useRef(null);

  // Compress state
  const [compressionResult, setCompressionResult] = useState(null);

  // Exam predictor state
  const [notesFile, setNotesFile] = useState(null);
  const [paperFiles, setPaperFiles] = useState([]);
  const [prediction, setPrediction] = useState(null);

  const stopVoice = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setAudioUrl((prevUrl) => {
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
      return '';
    });
  };

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  useEffect(() => {
    if (activeEditor && liveInputRef.current) {
      liveInputRef.current.focus();
    }
  }, [activeEditor]);

  const restoreSnapshot = (dataUrl) => {
    const canvas = canvasRef.current;
    if (!canvas || !dataUrl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataUrl;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const baseSnap = canvasHistory[historyIndex];
    if (!canvas || !baseSnap || isErasingDrag) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (activeEditor && activeEditor.value.trim()) {
        drawTextPatchOnContext(ctx, {
          x: activeEditor.x,
          y: activeEditor.y,
          value: activeEditor.value,
          fontSize,
          isBold,
          fontFamilyKey,
          textColor,
          patchBgColor,
        });
      }
    };
    img.src = baseSnap;
  }, [
    activeEditor,
    canvasHistory,
    historyIndex,
    fontSize,
    isBold,
    fontFamilyKey,
    textColor,
    patchBgColor,
    isErasingDrag,
  ]);

  const pushHistory = (canvas) => {
    const snap = canvas.toDataURL('image/png');
    setCanvasHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      const next = [...sliced.slice(-24), snap];
      setHistoryIndex(next.length - 1);
      return next;
    });
  };

  const handleUndoScreenshot = () => {
    setActiveEditor(null);
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    restoreSnapshot(canvasHistory[nextIdx]);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (activeTab !== 'screenshot') return;
      const isUndo = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey;
      if (isUndo && document.activeElement !== liveInputRef.current && historyIndex > 0) {
        e.preventDefault();
        handleUndoScreenshot();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const commitActiveEditor = () => {
    if (!activeEditor) return;
    const canvas = canvasRef.current;
    const textToDraw = activeEditor.value;
    const x = activeEditor.x;
    const y = activeEditor.y;
    setActiveEditor(null);

    if (!canvas || !textToDraw.trim()) return;
    const ctx = canvas.getContext('2d');
    const baseSnap = canvasHistory[historyIndex];
    if (!ctx || !baseSnap) return;

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      drawTextPatchOnContext(ctx, {
        x,
        y,
        value: textToDraw,
        fontSize,
        isBold,
        fontFamilyKey,
        textColor,
        patchBgColor,
      });
      pushHistory(canvas);
    };
    img.src = baseSnap;
  };

  const handleScreenshotUpload = (e) => {
    const uploadedImg = e.target.files?.[0];
    if (!uploadedImg) return;

    setActiveEditor(null);
    setMatchMode(false);
    setEraseMode(false);
    setMatchedBadge('');
    setScreenshotFile(uploadedImg);
    setCanvasHistory([]);
    setHistoryIndex(-1);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        baseImageRef.current = img;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const maxWidth = 820;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        canvas.width = w;
        canvas.height = h;
        setFontSize(estimateInitialFontSize(w, h));

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const initialSnap = canvas.toDataURL('image/png');
        setCanvasHistory([initialSnap]);
        setHistoryIndex(0);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(uploadedImg);
  };

  const getCanvasPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(canvas.width - 1, Math.round((e.clientX - rect.left) * scaleX))),
      y: Math.max(0, Math.min(canvas.height - 1, Math.round((e.clientY - rect.top) * scaleY))),
    };
  };

  const stampEraseAtPoint = (pt) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const patchW = Math.max(14, Math.round(fontSize * 1.1));
    const patchH = Math.max(14, Math.round(fontSize * 1.35));
    ctx.save();
    ctx.fillStyle = patchBgColor;
    ctx.fillRect(
      Math.max(0, pt.x - Math.round(patchW / 2)),
      Math.max(0, pt.y - Math.round(patchH / 2)),
      patchW,
      patchH
    );
    ctx.restore();
  };

  const handleCanvasPointerDown = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || !baseImageRef.current) return;

    if (eraseMode) {
      setActiveEditor(null);
      setIsErasingDrag(true);
      stampEraseAtPoint(getCanvasPoint(e));
    }
  };

  const handleCanvasPointerMove = (e) => {
    if (!eraseMode || !isErasingDrag) return;
    stampEraseAtPoint(getCanvasPoint(e));
  };

  const handleCanvasPointerUp = () => {
    if (!eraseMode || !isErasingDrag) return;
    setIsErasingDrag(false);
    const canvas = canvasRef.current;
    if (canvas) {
      pushHistory(canvas);
    }
  };

  const openEditorAtPoint = (pt, openTypingBox = true) => {
    const canvas = canvasRef.current;
    const baseSnap = canvasHistory[historyIndex];
    if (!canvas || !baseSnap) return;

    const offscreen = document.createElement('canvas');
    offscreen.width = canvas.width;
    offscreen.height = canvas.height;
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) return;

    const img = new Image();
    img.onload = () => {
      offCtx.drawImage(img, 0, 0, offscreen.width, offscreen.height);

      const rowMatch = analyzeTextRowAtPoint(offCtx, offscreen, pt.x, pt.y, fontSize);
      const nextSize = rowMatch ? rowMatch.fontSize : fontSize;
      const centerY = rowMatch ? rowMatch.rowCenterY : pt.y;

      if (rowMatch) {
        setFontSize(nextSize);
        setPatchBgColor(rowMatch.bgHex);
        if (rowMatch.inkHex) {
          setTextColor(rowMatch.inkHex);
        }
        setIsBold(rowMatch.isBold);
        setMatchedBadge(`Matched Row: ${nextSize}px`);
      }

      if (openTypingBox) {
        const boxHeight = Math.round(nextSize * 1.48);
        setActiveEditor({
          x: pt.x,
          y: Math.max(0, Math.round(centerY - boxHeight / 2)),
          value: '',
        });
      }
    };
    img.src = baseSnap;
  };

  const handleCanvasClick = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || !baseImageRef.current || eraseMode) return;

    if (activeEditor) {
      commitActiveEditor();
      return;
    }

    const pt = getCanvasPoint(e);

    if (matchMode) {
      openEditorAtPoint(pt, false);
      setMatchMode(false);
      return;
    }

    openEditorAtPoint(pt, true);
  };

  const handleResetScreenshot = () => {
    setActiveEditor(null);
    setMatchedBadge('');
    if (canvasHistory.length === 0) return;
    setHistoryIndex(0);
    restoreSnapshot(canvasHistory[0]);
  };

  const handleDownloadScreenshot = () => {
    if (activeEditor) {
      commitActiveEditor();
    }
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas || !screenshotFile) {
        alert('Please upload a screenshot first.');
        return;
      }
      const link = document.createElement('a');
      const baseName = screenshotFile.name.replace(/\.[^/.]+$/, '') || 'screenshot';
      link.download = `edited_${baseName}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    }, 40);
  };

  const speakText = async (text, languageLabel) => {
    if (!text?.trim()) {
      alert('No explanation text available for voice playback.');
      return;
    }

    stopVoice();
    setGeneratingAudio(true);

    const formData = new FormData();
    formData.append('text', text);
    formData.append('language', languageLabel);

    try {
      const res = await fetch(`${API_BASE}/api/tts`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not generate voice audio.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Voice error.';
      alert(message);
    } finally {
      setGeneratingAudio(false);
    }
  };

  const handleExplainTopicEasy = async (topic, languageOverride = null) => {
    const langToUse = languageOverride || selectedLanguage;
    if (!file) {
      alert('Please upload a PDF first.');
      return;
    }

    stopVoice();
    setSelectedTopic(topic);
    setEasyExplanation('');
    setExplainingTopic(true);

    const formData = new FormData();
    formData.append('filename', file.name);
    formData.append('topic', topic);
    formData.append('language', langToUse);

    try {
      const res = await fetch(`${API_BASE}/api/explain-topic`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to explain topic');
      setEasyExplanation(data.explanation);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error explaining topic.';
      alert(message);
    } finally {
      setExplainingTopic(false);
    }
  };

  const handleFileUpload = async (e) => {
    const uploadedFile = e.target.files?.[0];
    if (!uploadedFile) return;

    stopVoice();
    setFile(uploadedFile);
    setInsights(null);
    setSelectedTopic('');
    setEasyExplanation('');
    setChatHistory([]);
    setCompressionResult(null);
    setLoading(true);

    const formData = new FormData();
    formData.append('file', uploadedFile);

    try {
      const res = await fetch(`${API_BASE}/api/process-pdf`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to process PDF');
      setInsights(data.insights);
      setActiveTab('insights');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error processing PDF.';
      alert(`${message} Make sure the backend is running.`);
    } finally {
      setLoading(false);
    }
  };

  const handleAskQuestion = async (customQuestion = null) => {
    const query = (customQuestion ?? question).trim();
    if (!query) return;
    if (!file) {
      alert('Please upload a PDF first.');
      return;
    }

    setChatHistory((prev) => [...prev, { role: 'user', content: query }]);
    if (!customQuestion) setQuestion('');
    setLoading(true);

    const formData = new FormData();
    formData.append('filename', file.name);
    formData.append('question', query);
    formData.append('simple_mode', String(simpleMode));

    try {
      const res = await fetch(`${API_BASE}/api/ask-question`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to get answer');
      setChatHistory((prev) => [...prev, { role: 'assistant', content: data.answer }]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error asking question.';
      alert(message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompress = async () => {
    if (!file) {
      alert('Please upload a PDF first.');
      return;
    }

    setLoading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch(`${API_BASE}/api/compress-pdf`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to compress PDF');
      setCompressionResult(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error compressing PDF.';
      alert(message);
    } finally {
      setLoading(false);
    }
  };

  const handlePredictExam = async () => {
    if (paperFiles.length === 0) {
      alert('Please select at least one faculty question paper.');
      return;
    }

    setLoading(true);
    const formData = new FormData();
    if (notesFile) formData.append('notes_file', notesFile);
    paperFiles.forEach((p) => formData.append('papers', p));

    try {
      const res = await fetch(`${API_BASE}/api/predict-exam`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to predict exam paper');
      setPrediction(data.prediction);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error predicting exam paper.';
      alert(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTab = (tabId) => {
    if (tabId !== 'insights') {
      stopVoice();
    }
    setActiveTab(tabId);
  };

  const filteredTopics =
    insights?.topics?.filter((t) =>
      t.toLowerCase().includes(searchQuery.trim().toLowerCase())
    ) || [];

  const canvasWidth = canvasRef.current?.width || 820;
  const canvasHeight = canvasRef.current?.height || 400;
  const leftPercent = activeEditor ? (activeEditor.x / canvasWidth) * 100 : 0;
  const topPercent = activeEditor ? (activeEditor.y / canvasHeight) * 100 : 0;
  const activeFontStack = FONT_FAMILIES[fontFamilyKey] || FONT_FAMILIES.sans;

  return (
    <div className="gemini-shell">
      {/* Dark Gemini Sidebar */}
      <aside className={`gemini-sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
        <div>
          <div className="gemini-topbar-row">
            {sidebarOpen && (
              <div className="gemini-brand">
                <span className="gemini-star">
                  <Sparkles size={13} />
                </span>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {sidebarOpen && (
                <button
                  type="button"
                  className="gemini-icon-btn"
                  title="Filter topics"
                  onClick={() => handleSelectTab('insights')}
                >
                  <Search size={18} />
                </button>
              )}
              <button
                type="button"
                className="gemini-icon-btn"
                title="Toggle sidebar"
                onClick={() => setSidebarOpen((prev) => !prev)}
              >
                <PanelLeft size={18} />
              </button>
            </div>
          </div>

          <nav className="gemini-nav-list">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              if (item.isUpload) {
                return (
                  <label key={item.id} className="gemini-nav-item" title={item.label}>
                    <Icon size={18} />
                    {sidebarOpen && <span>{file ? `New PDF (${file.name})` : item.label}</span>}
                    <input
                      type="file"
                      accept=".pdf"
                      style={{ display: 'none' }}
                      onChange={handleFileUpload}
                    />
                  </label>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`gemini-nav-item ${activeTab === item.id ? 'active' : ''}`}
                  title={item.label}
                >
                  <Icon size={18} />
                  {sidebarOpen && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {sidebarOpen && (
          <div className="gemini-subcard" style={{ fontSize: '12px', color: '#9aa0a6' }}>
            <div style={{ color: '#e3e3e3', fontWeight: 500, marginBottom: '4px' }}>
              {file ? `Active PDF: ${file.name}` : 'No PDF uploaded yet'}
            </div>
            <div>Backend: localhost:8000</div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <main className="gemini-main">
        <header className="gemini-header">
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 500, color: '#f1f3f4' }}>
              PDF Buddy · AI Study &amp; Exam Studio
            </h1>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#9aa0a6' }}>
              Topics, summaries, Easy Mode Q&amp;A, screenshot text editor, compressor, and exam predictor.
            </p>
          </div>

          <label className="gemini-btn-primary">
            <Upload size={16} />
            <span>{file ? 'Upload Another PDF' : 'Upload PDF'}</span>
            <input
              type="file"
              accept=".pdf"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
            />
          </label>
        </header>

        <div className="gemini-content">
          <div className="gemini-container">
            {loading && (
              <div className="gemini-card" style={{ padding: '14px 20px', color: '#8ab4f8' }}>
                Working on your request...
              </div>
            )}

            {activeTab === 'insights' && (
              <div className="gemini-card">
                {insights ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}
                      >
                        <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 500 }}>
                          Important Topics (Easy Explain + Voice)
                        </h2>

                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                          <label htmlFor="topic-lang-select" style={{ fontSize: '13px', color: '#9aa0a6' }}>
                            Language:
                          </label>
                          <select
                            id="topic-lang-select"
                            value={selectedLanguage}
                            onChange={(e) => {
                              const nextLang = e.target.value;
                              setSelectedLanguage(nextLang);
                              if (selectedTopic) {
                                handleExplainTopicEasy(selectedTopic, nextLang);
                              }
                            }}
                            style={{
                              padding: '7px 14px',
                              borderRadius: '999px',
                              backgroundColor: '#282a2c',
                              color: '#e3e3e3',
                              border: '1px solid #3c4043',
                              fontSize: '13px',
                              cursor: 'pointer',
                            }}
                          >
                            {LANGUAGES.map((lang) => (
                              <option key={lang.label} value={lang.label}>
                                {lang.label}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Filter topics..."
                            style={{ maxWidth: '190px', padding: '7px 14px', fontSize: '13px' }}
                            className="gemini-input"
                          />
                        </div>
                      </div>

                      <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#9aa0a6' }}>
                        Pick your preferred language above, then click any topic to get an easy explanation and listen in voice.
                      </p>

                      <div className="gemini-chip-row">
                        {filteredTopics.map((t, i) => (
                          <button
                            key={i}
                            type="button"
                            className="gemini-chip"
                            onClick={() => handleExplainTopicEasy(t)}
                            style={
                              selectedTopic === t
                                ? { backgroundColor: '#2b3a55', borderColor: '#8ab4f8', color: '#eef4ff' }
                                : undefined
                            }
                          >
                            {t}
                          </button>
                        ))}
                      </div>

                      {(explainingTopic || easyExplanation) && (
                        <div className="gemini-subcard" style={{ marginTop: '16px' }}>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              marginBottom: '10px',
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '15px', fontWeight: 500, color: '#f1f3f4' }}>
                                Easy Explanation: {selectedTopic}
                              </div>
                              <div style={{ fontSize: '12px', color: '#9aa0a6' }}>
                                Language: {selectedLanguage}
                              </div>
                            </div>

                            {easyExplanation && (
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  type="button"
                                  className="gemini-btn-primary"
                                  style={{ padding: '7px 14px', fontSize: '13px' }}
                                  disabled={generatingAudio}
                                  onClick={() => speakText(easyExplanation, selectedLanguage)}
                                >
                                  <Volume2 size={15} />
                                  <span>
                                    {generatingAudio
                                      ? 'Generating Voice...'
                                      : audioUrl
                                      ? 'Regenerate Voice'
                                      : 'Listen in Voice'}
                                  </span>
                                </button>
                                {audioUrl && (
                                  <button
                                    type="button"
                                    className="gemini-chip"
                                    onClick={stopVoice}
                                  >
                                    <Square size={13} style={{ display: 'inline', marginRight: '5px' }} />
                                    Clear Audio
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {audioUrl && (
                            <div style={{ marginBottom: '12px' }}>
                              <audio
                                controls
                                autoPlay
                                src={audioUrl}
                                style={{ width: '100%', height: '38px' }}
                              />
                            </div>
                          )}

                          {explainingTopic ? (
                            <p style={{ margin: 0, fontSize: '14px', color: '#8ab4f8' }}>
                              Preparing an easy {selectedLanguage} explanation...
                            </p>
                          ) : (
                            <p
                              style={{
                                margin: 0,
                                fontSize: '14px',
                                color: '#e3e3e3',
                                lineHeight: 1.7,
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {easyExplanation}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="gemini-subcard">
                      <h2 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: 500 }}>
                        Summary
                      </h2>
                      <p style={{ margin: 0, color: '#d2d4d8', lineHeight: 1.65, fontSize: '14px' }}>
                        {insights.summary}
                      </p>
                    </div>

                    <div>
                      <h2 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: 500 }}>
                        Key Features / Takeaways
                      </h2>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: '20px',
                          color: '#d2d4d8',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          fontSize: '14px',
                          lineHeight: 1.55,
                        }}
                      >
                        {insights.key_features?.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : (
                  <label className="gemini-upload-box">
                    <FileText size={28} color="#8ab4f8" />
                    <div style={{ fontWeight: 500, fontSize: '15px' }}>
                      Upload a PDF to generate topics, summary, and takeaways
                    </div>
                    <div style={{ fontSize: '13px', color: '#9aa0a6' }}>
                      Click here or use &ldquo;New PDF chat&rdquo; in the sidebar
                    </div>
                    <input
                      type="file"
                      accept=".pdf"
                      style={{ display: 'none' }}
                      onChange={handleFileUpload}
                    />
                  </label>
                )}
              </div>
            )}

            {activeTab === 'qa' && (
              <div className="gemini-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 500 }}>Q&amp;A</h2>
                    <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#9aa0a6' }}>
                      {file ? `Document: ${file.name}` : 'Upload a PDF first to ask questions'}
                    </p>
                  </div>

                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={() => setSimpleMode((prev) => !prev)}
                  >
                    <SlidersHorizontal size={14} style={{ display: 'inline', marginRight: '6px' }} />
                    Easy Mode: {simpleMode ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="gemini-chat-box">
                  {chatHistory.length === 0 ? (
                    <div style={{ margin: 'auto', color: '#9aa0a6', fontSize: '14px' }}>
                      Ask a question about your uploaded PDF below.
                    </div>
                  ) : (
                    chatHistory.map((msg, i) => (
                      <div
                        key={i}
                        className={msg.role === 'user' ? 'gemini-bubble-user' : 'gemini-bubble-ai'}
                      >
                        {msg.content}
                      </div>
                    ))
                  )}
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAskQuestion()}
                    placeholder="Ask anything about your PDF..."
                    className="gemini-input"
                  />
                  <button
                    type="button"
                    className="gemini-btn-primary"
                    onClick={() => handleAskQuestion()}
                  >
                    <Send size={15} />
                    <span>Ask</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'screenshot' && (
              <div className="gemini-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 500 }}>
                      Edit Screenshot Text &amp; Download
                    </h2>
                    <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#9aa0a6' }}>
                      Auto-matches row size &amp; colors on click, supports Erase brush &amp; font style, and renders live preview.
                    </p>
                  </div>

                  <label className="gemini-chip" style={{ cursor: 'pointer' }}>
                    <Upload size={14} style={{ display: 'inline', marginRight: '6px' }} />
                    <span>{screenshotFile ? `Change (${screenshotFile.name})` : 'Upload Screenshot'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handleScreenshotUpload}
                    />
                  </label>
                </div>

                <div
                  className="gemini-subcard"
                  style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}
                >
                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={() => {
                      setEraseMode(false);
                      setMatchMode((prev) => !prev);
                    }}
                    style={
                      matchMode
                        ? { backgroundColor: '#2b3a55', borderColor: '#8ab4f8', color: '#eef4ff' }
                        : undefined
                    }
                  >
                    <Ruler size={13} style={{ display: 'inline', marginRight: '5px' }} />
                    {matchMode ? 'Click a Letter Now...' : 'Match Letter'}
                  </button>

                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={() => {
                      setMatchMode(false);
                      setActiveEditor(null);
                      setEraseMode((prev) => !prev);
                    }}
                    style={
                      eraseMode
                        ? { backgroundColor: '#2b3a55', borderColor: '#8ab4f8', color: '#eef4ff' }
                        : undefined
                    }
                  >
                    <Eraser size={13} style={{ display: 'inline', marginRight: '5px' }} />
                    {eraseMode ? 'Erase: ON' : 'Erase'}
                  </button>

                  {matchedBadge && (
                    <span style={{ fontSize: '12px', color: '#8ab4f8', fontWeight: 500 }}>
                      {matchedBadge}
                    </span>
                  )}

                  <select
                    aria-label="Font family"
                    value={fontFamilyKey}
                    onChange={(e) => setFontFamilyKey(e.target.value)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '999px',
                      backgroundColor: '#282a2c',
                      color: '#e3e3e3',
                      border: '1px solid #3c4043',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="sans">Sans</option>
                    <option value="serif">Serif</option>
                    <option value="mono">Mono</option>
                  </select>

                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={() => setIsBold((prev) => !prev)}
                    style={
                      isBold
                        ? { backgroundColor: '#2b3a55', borderColor: '#8ab4f8', color: '#eef4ff' }
                        : undefined
                    }
                  >
                    <Bold size={13} style={{ display: 'inline', marginRight: '4px' }} />
                    Bold
                  </button>

                  <label style={{ fontSize: '12px', color: '#9aa0a6', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    Font Size
                    <input
                      type="number"
                      min={10}
                      max={64}
                      value={fontSize}
                      onChange={(e) => {
                        setMatchedBadge('');
                        setFontSize(Math.max(10, Math.min(64, Number(e.target.value) || 22)));
                      }}
                      style={{
                        width: '62px',
                        padding: '5px 8px',
                        borderRadius: '999px',
                        backgroundColor: '#282a2c',
                        color: '#e3e3e3',
                        border: '1px solid #3c4043',
                        fontSize: '12px',
                      }}
                    />
                    <span>px</span>
                  </label>

                  <label style={{ fontSize: '12px', color: '#9aa0a6', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    Text Color
                    <input
                      type="color"
                      value={textColor}
                      onChange={(e) => setTextColor(e.target.value)}
                      style={{ width: '28px', height: '24px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                    />
                  </label>

                  <label style={{ fontSize: '12px', color: '#9aa0a6', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    BG Patch
                    <input
                      type="color"
                      value={patchBgColor}
                      onChange={(e) => setPatchBgColor(e.target.value)}
                      style={{ width: '28px', height: '24px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                    />
                  </label>

                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={handleUndoScreenshot}
                    disabled={historyIndex <= 0}
                  >
                    <Undo2 size={13} style={{ display: 'inline', marginRight: '5px' }} />
                    Undo
                  </button>

                  <button
                    type="button"
                    className="gemini-chip"
                    onClick={handleResetScreenshot}
                    disabled={historyIndex <= 0}
                  >
                    <Trash2 size={13} style={{ display: 'inline', marginRight: '5px' }} />
                    Reset
                  </button>
                </div>

                {eraseMode && (
                  <div style={{ fontSize: '13px', color: '#8ab4f8' }}>
                    Click or drag over old letters to wipe them with BG Patch, then click Erase again to type new text.
                  </div>
                )}

                {activeEditor && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#8ab4f8' }}>
                    <span>Live preview active — type or Backspace text, use Arrow keys to nudge, then press Enter or click Apply.</span>
                    <button
                      type="button"
                      className="gemini-chip"
                      onClick={commitActiveEditor}
                    >
                      Apply
                    </button>
                  </div>
                )}

                <div
                  style={{
                    borderRadius: '18px',
                    border: '1px dashed #3c4043',
                    backgroundColor: '#17181a',
                    padding: '14px',
                    overflowX: 'auto',
                    textAlign: 'center',
                  }}
                >
                  {!screenshotFile && (
                    <label className="gemini-upload-box" style={{ border: 'none', padding: '28px 12px' }}>
                      <ImageIcon size={28} color="#8ab4f8" />
                      <div style={{ fontWeight: 500, fontSize: '15px' }}>
                        Upload any screenshot to edit text
                      </div>
                      <div style={{ fontSize: '13px', color: '#9aa0a6' }}>
                        Supports PNG, JPG, JPEG, WebP
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleScreenshotUpload}
                      />
                    </label>
                  )}

                  <div
                    style={{
                      position: 'relative',
                      display: screenshotFile ? 'inline-block' : 'none',
                      maxWidth: '100%',
                    }}
                  >
                    <canvas
                      ref={canvasRef}
                      onClick={handleCanvasClick}
                      onPointerDown={handleCanvasPointerDown}
                      onPointerMove={handleCanvasPointerMove}
                      onPointerUp={handleCanvasPointerUp}
                      onPointerLeave={handleCanvasPointerUp}
                      style={{
                        display: 'block',
                        maxWidth: '100%',
                        borderRadius: '12px',
                        cursor: eraseMode ? 'cell' : matchMode ? 'crosshair' : 'text',
                        touchAction: eraseMode ? 'none' : 'auto',
                      }}
                    />

                    {activeEditor && (
                      <input
                        ref={liveInputRef}
                        type="text"
                        value={activeEditor.value}
                        onChange={(e) =>
                          setActiveEditor((prev) => (prev ? { ...prev, value: e.target.value } : null))
                        }
                        onKeyDown={(e) => {
                          const step = e.shiftKey ? 5 : 1;
                          if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            setActiveEditor((prev) => (prev ? { ...prev, x: Math.max(0, prev.x - step) } : null));
                          } else if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            setActiveEditor((prev) => (prev ? { ...prev, x: Math.min(canvasWidth - 10, prev.x + step) } : null));
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setActiveEditor((prev) => (prev ? { ...prev, y: Math.max(0, prev.y - step) } : null));
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setActiveEditor((prev) => (prev ? { ...prev, y: Math.min(canvasHeight - 10, prev.y + step) } : null));
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            commitActiveEditor();
                          } else if (e.key === 'Escape') {
                            setActiveEditor(null);
                          }
                        }}
                        placeholder="Type text..."
                        style={{
                          position: 'absolute',
                          left: `${leftPercent}%`,
                          top: `${topPercent}%`,
                          fontSize: `${fontSize}px`,
                          fontWeight: isBold ? 600 : 500,
                          fontFamily: activeFontStack,
                          color: 'transparent',
                          caretColor: '#8ab4f8',
                          backgroundColor: 'transparent',
                          border: '1px dashed rgba(138, 180, 248, 0.7)',
                          borderRadius: '4px',
                          padding: '1px 4px',
                          outline: 'none',
                          minWidth: '90px',
                          zIndex: 10,
                        }}
                      />
                    )}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="gemini-btn-primary"
                    onClick={handleDownloadScreenshot}
                  >
                    <Download size={16} />
                    <span>Download Edited Screenshot</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'compress' && (
              <div className="gemini-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 500 }}>
                  Compress Uploaded PDF
                </h2>
                <div>
                  <button type="button" className="gemini-btn-primary" onClick={handleCompress}>
                    <Minimize2 size={16} />
                    <span>Compress PDF Now</span>
                  </button>
                </div>

                {compressionResult && (
                  <div className="gemini-subcard" style={{ fontSize: '14px' }}>
                    <p style={{ margin: '0 0 6px' }}>
                      Original Size: <strong>{compressionResult.original_size_mb} MB</strong>
                    </p>
                    <p style={{ margin: '0 0 10px' }}>
                      Compressed Size: <strong>{compressionResult.compressed_size_mb} MB</strong>
                    </p>
                    <a
                      href={compressionResult.download_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#8ab4f8', textDecoration: 'underline', fontWeight: 500 }}
                    >
                      Download Compressed PDF
                    </a>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'predict' && (
              <div className="gemini-card" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 500 }}>
                    Tomorrow&rsquo;s Exam Predictor
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#9aa0a6' }}>
                    Upload your lecture notes and faculty question paper(s) to predict likely questions.
                  </p>
                </div>

                <div className="gemini-grid-2">
                  <div className="gemini-subcard">
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '8px' }}>
                      Notes PDF (Optional)
                    </label>
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={(e) => setNotesFile(e.target.files?.[0] || null)}
                      style={{ fontSize: '13px', color: '#d2d4d8', width: '100%' }}
                    />
                    {notesFile && (
                      <div style={{ fontSize: '12px', color: '#8ab4f8', marginTop: '8px' }}>
                        {notesFile.name}
                      </div>
                    )}
                  </div>

                  <div className="gemini-subcard">
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '8px' }}>
                      Faculty Question Paper(s)
                    </label>
                    <input
                      type="file"
                      accept=".pdf"
                      multiple
                      onChange={(e) => setPaperFiles(Array.from(e.target.files || []))}
                      style={{ fontSize: '13px', color: '#d2d4d8', width: '100%' }}
                    />
                    {paperFiles.length > 0 && (
                      <div style={{ fontSize: '12px', color: '#8ab4f8', marginTop: '8px' }}>
                        {paperFiles.map((f) => f.name).join(', ')}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <button type="button" className="gemini-btn-primary" onClick={handlePredictExam}>
                    <Sparkles size={16} />
                    <span>Predict Tomorrow&rsquo;s Paper</span>
                  </button>
                </div>

                {prediction && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    <div>
                      <h3 style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 500 }}>
                        High-Probability Topics
                      </h3>
                      <div className="gemini-chip-row">
                        {prediction.high_probability_topics?.map((topic, i) => (
                          <span key={i} className="gemini-chip">
                            {topic}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="gemini-subcard">
                      <h3 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 500 }}>
                        Faculty Pattern Notes
                      </h3>
                      <p style={{ margin: 0, fontSize: '14px', color: '#d2d4d8', lineHeight: 1.6 }}>
                        {prediction.faculty_pattern_notes}
                      </p>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 500 }}>
                        Predicted Questions
                      </h3>
                      {prediction.predicted_questions?.map((q, i) => (
                        <div key={i} className="gemini-subcard">
                          <div style={{ fontWeight: 500, fontSize: '14px' }}>
                            Q{i + 1}. {q.question} ({q.likely_marks_or_type})
                          </div>
                          <div style={{ fontSize: '13px', color: '#9aa0a6', marginTop: '6px' }}>
                            {q.why_predicted}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div>
                      <h3 style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 500 }}>
                        Tonight&rsquo;s Revision Checklist
                      </h3>
                      <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '14px', color: '#d2d4d8' }}>
                        {prediction.tonight_revision_checklist?.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}