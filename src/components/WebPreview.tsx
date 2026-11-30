import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { translate, translateNotice, type Locale } from "../i18n";
import { executeJavaScript, type ExecutionResult } from "../js-tool-runtime";
import { previewDocument } from "../web-preview";
import { PreviewConsole } from "./PreviewConsole";
import type { ConsoleEntry } from "../js-tool-runtime";
import type { CSSProperties, ReactNode } from "react";
import { CirclePause, Download, Maximize2, Minimize2, PanelLeft, Pause, Play, ShieldCheck, TriangleAlert } from "lucide-react";
import { downloadPreview, javascriptPreviewReport } from "../preview-export";
import { pauseStaticPreviewEvent } from "../preview-resources";
import { subscribePreviewMessages } from "../preview-console-router";

export function WebPreview({ source, language, locale, highlightedCode }: { source: string; language: string; locale: Locale; highlightedCode: ReactNode }) {
  const [size, setSize] = useState("responsive");
  const [fullscreen, setFullscreen] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [result, setResult] = useState<ExecutionResult>();
  const [running, setRunning] = useState(false);
  const [showCode, setShowCode] = useState(true);
  const [wrapCode, setWrapCode] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");
  const [codeWidth, setCodeWidth] = useState(50);
  const [dragging, setDragging] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const sourceId = useId();
  const pauseNoteId = useId();
  const previewRiskId = useId();
  const javascriptNoteId = useId();
  const pauseButton = useRef<HTMLButtonElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const restorePauseFocus = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const received = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const execution = useRef<AbortController | null>(null);
  const javascript = language === "javascript" || language === "js";
  const statusLabel = result && ({ success: "Execution succeeded", error: "Execution failed", timeout: "Execution timed out", cancelled: "Execution cancelled", limit: "Execution limit reached" } as const)[result.status];
  const documentSource = useMemo(() => javascript || paused ? "" : previewDocument(language, source, interactive), [javascript, paused, language, source, interactive]);
  useEffect(() => {
    setRunning(false); setResult(undefined); setEntries([]); setTruncated(false);
    return () => { execution.current?.abort(); execution.current = null; };
  }, [source, language]);
  useLayoutEffect(() => {
    const sourceWindow = frame.current?.contentWindow;
    if (!interactive || !sourceWindow) return;
    return subscribePreviewMessages(sourceWindow, (payload) => {
      if (!payload || typeof payload !== "object") return;
      const data = payload as { __lumaPreview?: unknown; truncated?: unknown; level?: unknown; text?: unknown };
      if (data.__lumaPreview !== 1) return;
      if (data.truncated === true) { setTruncated(true); return; }
      const { level, text } = data;
      if (typeof level !== "string" || !["log", "info", "warn", "error"].includes(level) || typeof text !== "string" || received.current >= 300) return;
      received.current++;
      setEntries((current) => [...current.slice(-99), { level: level as ConsoleEntry["level"], text: text.slice(0, 2000) }]);
    });
  }, [interactive, fullscreen]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const onPause = (event: Event) => {
      if (javascript || interactive || paused || fullscreen) return;
      const detail = (event as CustomEvent<{ paused: boolean }>).detail;
      if (!detail) return;
      detail.paused = true;
      setPaused(true);
    };
    panel.addEventListener(pauseStaticPreviewEvent, onPause);
    return () => panel.removeEventListener(pauseStaticPreviewEvent, onPause);
  }, [javascript, interactive, paused, fullscreen]);
  useLayoutEffect(() => { if (fullscreen && dialog.current && !dialog.current.open) dialog.current.showModal(); }, [fullscreen]);
  useLayoutEffect(() => { if (!fullscreen && restoreFocus.current) { fullscreenButton.current?.focus(); restoreFocus.current = false; } }, [fullscreen]);
  useLayoutEffect(() => {
    if (!restorePauseFocus.current) return;
    (paused ? resumeButton.current : pauseButton.current)?.focus();
    restorePauseFocus.current = false;
  }, [paused]);
  const togglePaused = () => { restorePauseFocus.current = true; setPaused((value) => !value); };
  const resetConsole = () => { setEntries([]); setTruncated(false); };
  const clearConsole = () => { setEntries([]); if (!interactive) setTruncated(false); };
  const resize = (next: boolean) => { if (!next) restoreFocus.current = true; if (!javascript) { received.current = 0; resetConsole(); } setFullscreen(next); };
  const run = async () => {
    if (execution.current) return;
    const controller = new AbortController();
    execution.current = controller; setResult(undefined); resetConsole(); setRunning(true);
    const next = await executeJavaScript({ code: source }, controller.signal);
    if (execution.current !== controller) return;
    execution.current = null; setRunning(false); setResult(next); setEntries([...next.console]); setTruncated(next.truncated);
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(source); setCopyNotice(translate(locale, "Copied.")); }
    catch { setCopyNotice(translate(locale, "Copy unavailable.")); }
  };
  const adjustWidth = (value: number) => setCodeWidth(Math.max(25, Math.min(75, Math.round(value))));
  const dragTo = (clientX: number) => {
    const bounds = workspace.current?.getBoundingClientRect();
    if (bounds?.width) adjustWidth((clientX - bounds.left) / bounds.width * 100);
  };
  const download = () => {
    if (javascript && result) downloadPreview(javascriptPreviewReport(result, entries, truncated), "javascript-result.txt", "text/plain;charset=utf-8");
    else if (!javascript) downloadPreview(previewDocument(language, source), "static-preview.html", "text/html;charset=utf-8");
  };
  const advice = result?.error && ({ timeout: "Reduce the calculation size and try again.", memory: "Reduce the data size and try again.", runtime: "Reload the app and try again.", input: "Provide valid input within the tool limits.", javascript: "Check the JavaScript code and try again.", unsupported: "Check whether this operation is supported." } as Record<string, string>)[result.error.code];
  const panel = <section ref={panelRef} className="rich-code-preview" aria-label={translate(locale, "Code preview")} data-preview-kind={javascript ? "javascript" : interactive ? "interactive" : "static"} data-paused={paused} data-fullscreen={fullscreen}>
    <div className="rich-preview-toolbar">
      <div className="rich-preview-title"><strong>{translate(locale, "Code preview")}</strong><span>{translate(locale, javascript ? "Offline JavaScript" : interactive ? "Interactive" : "Static")}</span></div>
      <div className="rich-preview-controls">
      {!javascript && <label>{translate(locale, "Preview size")}
        <select value={size} onChange={(event) => setSize(event.target.value)}>
          <option value="responsive">{translate(locale, "Responsive")}</option>
          <option value="mobile">{translate(locale, "Mobile (375 px)")}</option>
          <option value="tablet">{translate(locale, "Tablet (768 px)")}</option>
          <option value="desktop">{translate(locale, "Desktop (1280 px)")}</option>
        </select>
      </label>}
      <button type="button" className="rich-code-copy" disabled={javascript && !result} onClick={download}><Download size={15} aria-hidden="true" />{translate(locale, javascript ? "Download result" : "Download static preview")}</button>
      {fullscreen && <button type="button" className="rich-code-copy" aria-pressed={showCode} onClick={() => setShowCode((value) => !value)}><PanelLeft size={15} aria-hidden="true" />{translate(locale, showCode ? "Hide code" : "Show code")}</button>}
      {!javascript && !interactive && !paused && <button ref={pauseButton} type="button" className="rich-code-copy" aria-describedby={pauseNoteId} onClick={togglePaused}><Pause size={15} aria-hidden="true" />{translate(locale, "Pause static preview")}</button>}
      <button ref={fullscreenButton} autoFocus={fullscreen} type="button" className="rich-code-copy" onClick={() => fullscreen ? dialog.current?.close() : resize(true)}>{fullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}{translate(locale, fullscreen ? "Exit full screen" : "Full screen")}</button>
      </div>
    </div>
    <div ref={workspace} className="rich-preview-workspace" data-show-code={fullscreen && showCode} data-resizing={dragging} style={{ "--preview-code-width": `${codeWidth}%` } as CSSProperties}>
      {fullscreen && <section id={sourceId} className="rich-preview-source" hidden={!showCode} aria-label={translate(locale, "Source code")}>
        <div className="rich-preview-source-header"><strong>{translate(locale, "Source code")}</strong><div><button type="button" className="rich-code-copy" aria-pressed={wrapCode} onClick={() => setWrapCode((value) => !value)}>{translate(locale, "Wrap")}</button><button type="button" className="rich-code-copy" onClick={() => void copyCode()}>{translate(locale, "Copy code")}</button></div></div>
        <span className="rich-preview-source-status" role="status" aria-live="polite">{copyNotice}</span>
        <pre tabIndex={0} data-wrap={wrapCode} aria-label={translate(locale, "Source code")}><code>{highlightedCode}</code></pre>
      </section>}
      {fullscreen && showCode && <div className="rich-preview-resize" role="separator" tabIndex={0} aria-label={translate(locale, "Resize source panel")} aria-orientation="vertical" aria-controls={sourceId} aria-valuemin={25} aria-valuemax={75} aria-valuenow={codeWidth} aria-valuetext={`${codeWidth}%`} onKeyDown={(event) => {
        const next = event.key === "ArrowLeft" ? codeWidth - 5 : event.key === "ArrowRight" ? codeWidth + 5 : event.key === "Home" ? 25 : event.key === "End" ? 75 : undefined;
        if (next !== undefined) { event.preventDefault(); adjustWidth(next); }
      }} onPointerDown={(event) => { if (!event.isPrimary || event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); }} onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) dragTo(event.clientX); }} onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { dragTo(event.clientX); event.currentTarget.releasePointerCapture(event.pointerId); } setDragging(false); }} onLostPointerCapture={() => setDragging(false)} onDoubleClick={() => setCodeWidth(50)} />}
    <div className="rich-preview-output">
    {javascript ? <>
      <div className="rich-preview-notice">
      <div className="rich-preview-notice-content"><div className="rich-preview-notice-row"><ShieldCheck size={16} aria-hidden="true" /><p id={javascriptNoteId} className="rich-code-preview-note">{translate(locale, "JavaScript runs offline with a time and memory limit. Browser APIs and timers are unavailable.")}</p></div></div>
      <button type="button" className="rich-code-copy" aria-describedby={javascriptNoteId} onClick={() => running ? execution.current?.abort() : void run()}>{translate(locale, running ? "Stop execution" : "Run offline")}</button>
      </div>
      {running && <p role="status" className="rich-preview-running">{translate(locale, "Running JavaScript")}</p>}
      {result && <div role="status" className="rich-preview-result" data-status={result.status}><strong>{translate(locale, "Execution status")}: {statusLabel && translate(locale, statusLabel)}</strong>{result.error && <p>{translateNotice(locale, result.error.message)}</p>}{advice && <p>{translate(locale, advice)}</p>}{result.value && <><strong>{translate(locale, "Execution result")}</strong><pre tabIndex={0}>{result.value.text}</pre></>}</div>}
      {result && <PreviewConsole entries={entries} truncated={truncated} onClear={clearConsole} locale={locale} expandOnError={result.status === "error"} />}
    </> : <>
      <div className="rich-preview-notice">
      <div className="rich-preview-notice-content">
      {!interactive && <div className="rich-preview-notice-row"><ShieldCheck size={16} aria-hidden="true" /><div className="rich-preview-notice-copy"><p className="rich-code-preview-note">{translate(locale, "Static preview disables scripts and removes external links. Browser resource policies still apply.")}</p><p id={pauseNoteId} className="rich-code-preview-note">{translate(locale, "Pausing resets temporary changes, inputs and scroll position.")}</p></div></div>}
      <div className="rich-preview-notice-row" data-risk="true"><TriangleAlert size={16} aria-hidden="true" /><p id={previewRiskId} className="rich-code-preview-note">{translate(locale, "Interactive preview can navigate to external sites and may not stop if scripts hang. Only run trusted code.")}</p></div>
      {interactive && <div className="rich-preview-notice-extra"><p className="rich-code-preview-note">{translate(locale, "The download contains the original static preview; interactive changes and scripts are not included.")}</p><p className="rich-code-preview-note">{translate(locale, "Full screen restarts the preview.")}</p></div>}
      </div>
      <button type="button" className="rich-code-copy" aria-describedby={previewRiskId} aria-pressed={interactive} disabled={paused} onClick={() => { received.current = 0; resetConsole(); setInteractive((value) => !value); }}>{translate(locale, interactive ? "Stop interactive preview" : "Enable interactive preview")}</button>
      </div>
      <div className="rich-preview-viewport">{paused ? <div className="rich-preview-paused">
        <div className="rich-preview-paused-content">
          <span className="rich-preview-paused-icon" aria-hidden="true"><CirclePause size={22} /></span>
          <p role="status">{translate(locale, "Static preview paused. Resume to view it again.")}</p>
          <button ref={resumeButton} type="button" className="rich-code-copy rich-preview-resume" onClick={togglePaused}><Play size={15} aria-hidden="true" />{translate(locale, "Resume static preview")}</button>
        </div>
      </div> : <iframe ref={frame} data-size={size} title={translate(locale, "Code preview")} sandbox={interactive ? "allow-scripts" : ""} referrerPolicy="no-referrer" srcDoc={documentSource} />}</div>
      {interactive && <PreviewConsole entries={entries} truncated={truncated} onClear={clearConsole} locale={locale} />}
    </>}
    </div>
    </div>
  </section>;
  return fullscreen ? <dialog className="rich-preview-dialog" ref={dialog} aria-label={translate(locale, "Code preview")} onClose={() => resize(false)}>{panel}</dialog> : panel;
}
