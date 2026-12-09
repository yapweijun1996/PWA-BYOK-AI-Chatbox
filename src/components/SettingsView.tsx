import { ArrowLeft, Download, Upload, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DiagnosticResult } from "../provider-diagnostic";
import { replyErrorRecovery } from "../reply-error-recovery";
import { storage } from "../storage";
import { ProviderMark } from "./ProviderMark";
import { ProviderModelPicker } from "./ProviderModelPicker";
import { effortFor, effortSupportMessage, modelEffortInfo, unsupportedModelEffort } from "../reasoning-effort";
import { ReasoningEffortOptions } from "./ReasoningEffortOptions";
import { downloadBackup } from "../backup";
import { formatSize } from "../format-size";
import { interpolate, translateNotice } from "../i18n";
import { canRequestReasoning } from "../model-options";
import { labels, providerIds as providers } from "../types";
import { settingsSections } from "../settings-sections";
import type { useWorkspace } from "../use-workspace";
import { LmStudioAddressEditor } from "./LmStudioAddressEditor";
import { MemorySettings } from "./MemorySettings";
import { NetworkTroubleshooting } from "./NetworkTroubleshooting";
import { PreferenceFields } from "./Preferences";

type SettingsWorkspace = Pick<ReturnType<typeof useWorkspace>, "locale" | "t" | "threads" | "view" | "working" | "processingFiles" | "navigating" | "clearing" | "settings" | "settingsHeading" | "saveSettings" | "remove" | "chat" | "config" | "selectModel" | "setView" | "reasoningLabel" | "setReasoning" | "browseProvider" | "toggleConversationConfig" | "updateConfig" | "models" | "showKey" | "keyInput" | "setKeyInput" | "setShowKey" | "saveKey" | "setSaveKey" | "storeKey" | "deleteKey" | "hasSessionCredential" | "hasVault" | "hasLegacyVault" | "testConnection" | "testModelAccess" | "providerStatuses" | "selectedModel" | "usage" | "requestPersistence" | "exportData" | "exportPlan" | "importPreferences" | "setImportPreferences" | "importPreview" | "importDestination" | "finishImport" | "discardImport" | "clearData" | "preferences">;
export function SettingsView({ workspace, virtualExperiment, onVirtualExperiment, onImportBackup }: { workspace: SettingsWorkspace; virtualExperiment: boolean; onVirtualExperiment: (value: boolean) => void; onImportBackup: () => void }) {
  const { locale, t, threads, view, working, processingFiles, navigating, clearing, settings, settingsHeading, saveSettings, remove, chat, config, selectModel, setView, reasoningLabel, setReasoning, browseProvider, toggleConversationConfig, updateConfig, models, showKey, keyInput, setKeyInput, setShowKey, saveKey, setSaveKey, storeKey, deleteKey, hasSessionCredential, hasVault, hasLegacyVault, testConnection, testModelAccess, providerStatuses, selectedModel, usage, requestPersistence, exportData, exportPlan, importPreferences, setImportPreferences, importPreview, importDestination, finishImport, discardImport, clearData, preferences } = workspace;
  const importHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (view === "data" && importPreview) importHeading.current?.focus();
  }, [view, importPreview]);
  const [testing, setTesting] = useState<"catalog" | "model">();
  const [diagnosticState, setDiagnostic] = useState<(DiagnosticResult & { provider: string; endpoint: string; model: string })>();
  const diagnostic = diagnosticState?.provider === config.id && diagnosticState.endpoint === config.endpoint && diagnosticState.model === config.model ? diagnosticState : undefined;
  const testingRef = useRef(false);
  const diagnosticRevision = useRef(0);
  useEffect(() => {
    diagnosticRevision.current += 1;
    setDiagnostic(undefined);
    return () => { diagnosticRevision.current += 1; };
  }, [config.id, config.endpoint, config.model, keyInput, hasSessionCredential]);
  const runTest = async (kind: "catalog" | "model") => {
    if (testingRef.current) return;
    testingRef.current = true;
    setTesting(kind);
    setDiagnostic(undefined);
    const revision = diagnosticRevision.current;
    try {
      await (kind === "catalog" ? testConnection : testModelAccess)((result) => {
        if (revision !== diagnosticRevision.current) return;
        setDiagnostic({ ...result, provider: config.id, endpoint: config.endpoint, model: config.model, message: result.state === "success" ? kind === "catalog" ? "The model catalog responded. Chat access is not verified." : "The model returned a reply during this test." : result.message });
      });
    } finally {
      testingRef.current = false;
      setTesting(undefined);
    }
  };
  const recovery = diagnostic?.state === "error" ? replyErrorRecovery(diagnostic.message).guidance : undefined;
  const write = useSyncExternalStore(storage.subscribeWrites, storage.getWriteStatus);
  return (
          <section
            className="page settings-page"
            aria-labelledby="settings-title"
            aria-busy={clearing || undefined}
            inert={clearing || undefined}
          >
            <button className="back" onClick={() => setView("chat")}>
              <ArrowLeft size={16} aria-hidden="true" />
              {t(" Back to chat")}
            </button>
            <h1 id="settings-title" tabIndex={-1} ref={settingsHeading}>
              {t("Settings")}
            </h1>
            <nav className="settings-nav" aria-label={t("Settings sections")}>
              {settingsSections.map(([section, label]) => (
                <button
                  type="button"
                  className="tab"
                  aria-current={view === section ? "page" : undefined}
                  key={section}
                  onClick={() => setView(section)}
                >
                  {t(label)}
                </button>
              ))}
            </nav>
            {view === "providers" && (
              <section
                className="settings-section"
                aria-labelledby="providers-title"
              >
                <h2 id="providers-title">{t("AI providers")}</h2>
                <p className="subtitle">
                  {t(
                    "Connect your own model. Requests go directly from this browser to the selected provider.",
                  )}
                </p>
                <div className="provider-layout">
                <nav className="provider-tabs" aria-label={t("AI providers")}>
                  {providers.map((p) => (
                    <button
                      key={p}
                      className={`tab ${config.id === p ? "active" : ""}`}
                      aria-pressed={config.id === p}
                      aria-label={labels[p]}
                      data-status={providerStatuses[p]}
                      onClick={() => browseProvider(p)}
                    >
                      <ProviderMark provider={p} /><span className="provider-tab-label"><strong>{labels[p]}</strong><small>{t(providerStatuses[p])}</small></span>
                    </button>
                  ))}
                </nav>
                <div className="card provider-card">
                  <div className="card-heading">
                    <ProviderMark provider={config.id} />
                    <div>
                      <h2>{labels[config.id]}</h2>
                      <p>
                        {config.id === "lmstudio"
                          ? t("Connect to a local or trusted network server.")
                          : config.id === "openrouter"
                            ? t(
                                "Use an OpenRouter key to access its model catalog.",
                              )
                            : t("Use your own API key and choose a model.")}
                      </p>
                    </div>
                    <span className="provider-connection-status" role="status" data-status={providerStatuses[config.id]}>{t(providerStatuses[config.id])}</span>
                  </div>
                  <p className="provider-save-status" role="status">{keyInput ? t("Key entry is not applied until you select Use key.") : write.pending ? t("Saving local changes…") : write.lastOutcome === "failed" ? t("Last local save failed") : t("Provider settings save automatically on this device.")}</p>
                  <div className="button-row">
                    {settings.provider === config.id ? <span className="provider-default-badge">{t("Default provider")}</span> : <button
                      className="secondary"
                      type="button"
                      disabled={settings.provider === config.id}
                      onClick={() => void saveSettings({ provider: config.id })}
                    >
                      {t(
                        settings.provider === config.id
                          ? "Default provider"
                          : "Set as default provider",
                      )}
                    </button>}
                    {chat && (
                      <button
                        className="secondary"
                        type="button"
                        onClick={toggleConversationConfig}
                      >
                        {t(
                          chat.configOverride
                            ? "Use global model settings"
                            : "Use this model for the current chat",
                        )}
                      </button>
                    )}
                  </div>
                  <p className="provider-capability-note">{t("Provider settings are global. The current chat may use its own model settings.")}</p>
                  <section className="provider-connection" aria-label={t("Provider connection")}>
                  <div className="divider" />
                  <h3>
                    {config.id === "lmstudio"
                      ? t("API token (optional)")
                      : t("API key")}
                  </h3>
                  <label className="field">
                    {config.id === "lmstudio" ? t("Token") : t("Key")}
                    <div className="password-row">
                      <input
                        type={showKey ? "text" : "password"}
                        aria-label={config.id === "lmstudio" ? t("Token") : t("Key")}
                        autoComplete="off"
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder={t("Enter API key or token")}
                      />
                      <button
                        className="secondary"
                        onClick={() => setShowKey(!showKey)}
                      >
                        {showKey ? t("Hide") : t("Show")}
                      </button>
                    </div>
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={saveKey}
                      onChange={(e) => setSaveKey(e.target.checked)}
                    />{" "}
                    {t("Save encrypted on this device")}
                  </label>
                  <details className="provider-security-details">
                    <summary>{t("Key storage and privacy")}</summary>
                  <p className="hint">
                    {t(
                      "Keys are accessible to this app. Device storage does not protect against malicious scripts or a compromised device. Your provider receives your messages.",
                    )}
                  </p>
                  <p className="hint">{t("Saved keys are available automatically on this device. Anyone with access to this browser profile or malicious scripts may be able to use them.")}</p>
                  {config.id === "anthropic" && (
                    <p className="hint">{t("Anthropic requests use your API key directly in this browser. Use only on a trusted device and network. Your API usage may incur charges.")}</p>
                  )}
                  </details>
                  {hasLegacyVault && <p className="hint">{t("A key was saved with the old password system. Enter the API key again to replace it with password-free storage, or delete the old saved key.")}</p>}
                  <div className="button-row">
                    <button className="primary" onClick={() => void storeKey()}>
                      {t("Use key")}
                    </button>
                    {(hasVault || hasSessionCredential) && (
                      <>
                        <button
                          className="secondary"
                          onClick={() => void deleteKey()}
                        >
                          {t(hasVault ? "Delete saved key" : "Remove session key")}
                        </button>
                      </>
                    )}
                    <button className="secondary" type="button" disabled={Boolean(testing)} onClick={() => void runTest("catalog")}>
                      {t(testing === "catalog" ? "Testing connection…" : "Test connection")}
                    </button>
                    <button className="secondary" type="button" disabled={Boolean(testing)} onClick={() => void runTest("model")}>
                      {t(testing === "model" ? "Testing model access…" : "Test model access")}
                    </button>
                  </div>
                  <p className="hint">
                    {hasSessionCredential
                      ? t("A key or token is available for this session.")
                      : hasVault
                        ? t(hasLegacyVault ? "A legacy key requires replacement." : "Restoring saved key…")
                        : t("No key is saved.")}{" "}
                    {t(
                      "Testing requests the model list and may use network resources. A model list does not confirm the key or chat access.",
                    )}
                  </p>
                  <p className="hint">{t("Testing model access sends a short message and may incur provider charges.")}</p>
                  {diagnostic && <div className="provider-diagnostic" role="status" data-state={diagnostic.state}>
                    <strong>{t(diagnostic.kind === "catalog" ? "Connection diagnostic" : "Model access diagnostic")}</strong>
                    <p>{translateNotice(locale, diagnostic.message)}</p>
                    {recovery && recovery !== diagnostic.message && recovery !== "Review the error before retrying." && <p>{t(recovery)}</p>}
                    {diagnostic.network && <NetworkTroubleshooting kind={diagnostic.network} t={t} />}
                  </div>}
                  </section>
                  {config.id === "lmstudio" && (
                    <>
                      <LmStudioAddressEditor
                        locale={locale}
                        endpoint={config.endpoint}
                        onApply={(endpoint) =>
                          updateConfig({ endpoint, vision: false })
                        }
                      />
                      <p className="hint">
                        {t(
                          "Enable CORS in LM Studio. On a phone, use the computer’s network address; localhost refers to the phone. Browser local-network permission, HTTPS restrictions and firewall settings can affect access. Enable authentication when exposing the server.",
                        )}
                      </p>
                    </>
                  )}
                  {config.id === "openai" && <>
                    <label className="field">
                      {t("OpenAI API mode")}
                      <select value={config.openaiApi ?? "chat_completions"} onChange={(e) => void updateConfig({ openaiApi: e.target.value === "responses" ? "responses" : "chat_completions" })}>
                        <option value="chat_completions">Chat Completions</option>
                        <option value="responses">Responses API</option>
                      </select>
                    </label>
                    <p className="hint">{t("Responses API is experimental and has been tested with a mock interface. Tool history is stored on this device and sent with the active branch.")}</p>
                  </>}
                  <div className="provider-model-section">
                  <label className="field">
                    {t("Model ID")}
                    <input
                      list="model-list"
                      value={config.model}
                      onChange={(e) => {
                        const id = e.target.value;
                        selectModel(
                          config.id,
                          models.find((option) => option.id === id) || { id },
                        );
                      }}
                      placeholder={t("Enter a model ID or test connection")}
                    />
                  </label>
                  <ProviderModelPicker key={config.id} provider={config.id} models={models} onSelect={model => selectModel(config.id, model)} onLoad={() => runTest("catalog")} autoLoad={!keyInput && (hasSessionCredential || config.id === "lmstudio")} t={t} />
                  </div>
                  <div className="provider-capability-section">
                  <label className="field">
                    {t("Reasoning effort")}
                    <select disabled={!config.model.trim()} aria-invalid={unsupportedModelEffort(config.id, config.model, config.reasoningEfforts?.[config.model]) || undefined} aria-describedby="provider-effort-help" value={effortFor(config.id, config.reasoningEfforts?.[config.model])} onChange={(e) => {
                      const effort = effortFor(config.id, e.target.value);
                      void updateConfig({ reasoningEfforts: { ...config.reasoningEfforts, [config.model]: effort }, reasoningEffort: effort });
                    }}>
                      <ReasoningEffortOptions provider={config.id} model={config.model} value={config.reasoningEfforts?.[config.model]} t={t} />
                    </select>
                  </label>
                  <p className="hint">{t("Saved per provider and model. Only choose a level supported by the model; unsupported settings may be rejected. Existing conversation overrides keep their saved settings.")}</p>
                  <p id="provider-effort-help" className="provider-capability-note">{t(unsupportedModelEffort(config.id, config.model, config.reasoningEfforts?.[config.model]) ? "Selected reasoning effort is not supported by this model. Choose a supported level or Model default." : effortSupportMessage(config.id, config.model))}</p>
                  <p className="provider-capability-note">{selectedModel?.reasoning === true ? t("Reasoning is listed in provider metadata; supported effort levels may vary.") : modelEffortInfo(config.id, config.model).source !== "unknown" ? t("Reasoning support is described in provider documentation.") : t("Reasoning capability and supported effort levels are not confirmed for this model.")}</p>
                  <p className="provider-capability-note">{selectedModel?.vision === true ? t("Image input is listed in provider metadata.") : t("Image input capability is not confirmed by provider metadata.")} {selectedModel?.tools === true ? t("Tool calling is listed in provider metadata.") : t("Tool calling capability is not confirmed by this catalog.")}</p>
                  <datalist id="model-list">
                    {models.map(({ id }) => (
                      <option key={id} value={id} />
                    ))}
                  </datalist>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={config.vision}
                      onChange={(e) =>
                        updateConfig({ vision: e.target.checked })
                      }
                    />{" "}
                    {t("This model supports image input")}
                  </label>
                  <p className="hint">
                    {t(
                      "Enable only when your selected model supports images. Plain text attachments are sent as text.",
                    )}
                  </p>
                  {canRequestReasoning(config.id) && (
                    <>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={config.requestThoughts === true}
                          disabled={!config.model.trim()}
                          onChange={(e) => setReasoning(e.target.checked)}
                        />{" "}
                        {reasoningLabel}
                      </label>
                      <p className="hint">
                        {config.id === "gemini"
                          ? t(
                              "Enable for models that support thought summaries. Some requests or models return no summary.",
                            )
                          : t(
                              "Enable for supported models. Reasoning may affect cost, and some models do not expose it.",
                            )}
                      </p>
                    </>
                  )}
                  </div>
                </div>
                </div>
                <div className="info">
                  {t(
                    "Cloud providers may reject direct browser requests. This app does not include a proxy or server-side key store.",
                  )}
                </div>
              </section>
            )}
            {view === "data" && (
              <section
                className="settings-section"
                aria-labelledby="local-data-title"
              >
                <h2 id="local-data-title">{t("Local data")}</h2>
                <p className="subtitle">
                  {t("Manage your chats, attachments, and browser storage.")}
                </p>
                <MemorySettings locale={locale} disabled={clearing || working || navigating || processingFiles} />
                <div className="data-grid">
                  <div className="card">
                    <h2>{t("Local storage")}</h2>
                    <p>{translateNotice(locale, usage)}</p>
                    <div className="stat-row">
                      <div>
                        <strong>{threads.length}</strong>
                        <span>{t("Conversations")}</span>
                      </div>
                      <div>
                        <strong>
                          {threads.reduce(
                            (n, c) =>
                              n +
                              (c.draftAttachments?.length || 0) +
                              c.messages.reduce(
                                (s, m) => s + (m.attachments?.length || 0),
                                0,
                              ),
                            0,
                          )}
                        </strong>
                        <span>{t("Attachments")}</span>
                      </div>
                    </div>
                    <button
                      className="secondary"
                      onClick={() => void requestPersistence()}
                    >
                      {t("Request persistent storage")}
                    </button>
                  </div>
                  <div className="card">
                    <h2>{t("Backup")}</h2>
                    <p>
                      {t(
                        "Export conversations, attachments, and settings. API keys are excluded.",
                      )}
                    </p>
                    <div className="button-row">
                      <button className="primary" onClick={exportData}>
                        <Download size={16} />
                        {t(" Export backup")}
                      </button>
                      <button
                        className="secondary"
                        onClick={onImportBackup}
                        disabled={working || navigating || processingFiles}
                      >
                        <Upload size={16} />
                        {t(" Import backup")}
                      </button>
                    </div>
                    {exportPlan && (
                      <div aria-live="polite">
                        <p>
                          {t(
                            "The workspace does not fit in one 100 MiB backup.",
                          )}
                        </p>
                        {exportPlan.groups.length > 0 && (
                          <>
                            <p>
                              {t(
                                "Download each group and import the files one at a time. Each file includes projects and preferences.",
                              )}
                            </p>
                            <div className="button-row">
                              {exportPlan.groups.map(
                                ({ blob, count }, index) => (
                                  <button
                                    key={index}
                                    className="secondary"
                                    onClick={() =>
                                      downloadBackup(
                                        blob,
                                        `luma-chat-backup-${index + 1}-of-${exportPlan.groups.length}.json`,
                                      )
                                    }
                                  >
                                    {t("Download group")} {index + 1}/
                                    {exportPlan.groups.length} · {count}{" "}
                                    {t("conversations")} ·{" "}
                                    {formatSize(blob.size)}
                                  </button>
                                ),
                              )}
                            </div>
                          </>
                        )}
                        {exportPlan.tooLarge.length > 0 && (
                          <>
                            <p>
                              {t(
                                "Not backed up: each conversation below exceeds the limit on its own. Its local data has not been changed.",
                              )}
                            </p>
                            <ul>
                              {exportPlan.tooLarge.map((title, i) => (
                                <li key={i}>{title}</li>
                              ))}
                            </ul>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="info">
                  {t(
                    "Browser storage can be cleared or evicted. Keep a backup of conversations you need. Data does not automatically sync between devices.",
                  )}
                </div>
                {importPreview && (
                  <div className="card">
                    <h2 tabIndex={-1} ref={importHeading}>{t("Import preview")}</h2>
                    {importDestination && (
                      <p>
                        {t(
                          "Importing preferences will change the LM Studio server:",
                        )}{" "}
                        <code>{importDestination}</code>
                      </p>
                    )}
                    {importPreview.scope === "conversation" && (
                      <p><strong>{importPreview.conversations[0].title === "New chat" ? t("New chat") : importPreview.conversations[0].title}</strong></p>
                    )}
                    <p>
                      {importPreview.conversations.length}
                      {t(importPreview.conversations.length === 1 ? " conversation;" : " conversations;")}{" "}
                      {importPreview.existing.size}{" "}
                      {t(importPreview.existing.size === 1
                        ? "has an existing ID. Backups do not contain keys."
                        : "have an existing ID. Backups do not contain keys.")}
                    </p>
                    {importPreview.settings && (
                      <p>
                        <label>
                          <input
                            type="checkbox"
                            checked={importPreferences}
                            disabled={navigating}
                            onChange={(event) =>
                              setImportPreferences(event.target.checked)
                            }
                          />{" "}
                          {t("Also import appearance and provider settings")}
                        </label>
                      </p>
                    )}
                    <div className="button-row">
                      <button
                        className="primary"
                        disabled={working || navigating || processingFiles}
                        onClick={() => void finishImport(false)}
                      >
                        {t("Import and skip conflicts")}
                      </button>
                      <button
                        className="secondary"
                        disabled={working || navigating || processingFiles}
                        onClick={() => {
                          if (
                            confirm(
                              t(
                                "Replace existing conversations with matching IDs?",
                              ),
                            )
                          )
                            void finishImport(true);
                        }}
                      >
                        {t("Replace conflicts")}
                      </button>
                      <button
                        className="secondary"
                        disabled={navigating}
                        onClick={discardImport}
                      >
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                )}
                <div className="card">
                  <div className="section-head">
                    <h2>{t("Conversations")}</h2>
                    <button
                      className="danger"
                      onClick={() => void clearData()}
                      disabled={working || processingFiles || navigating}
                    >
                      <Trash2 size={16} />
                      {t(" Clear all local data")}
                    </button>
                  </div>
                  {threads.length === 0 ? (
                    <p className="muted">{t("No conversations yet.")}</p>
                  ) : (
                    <div className="data-list">
                      {threads.map((c) => (
                        <div className="data-item" key={c.id}>
                          <div>
                            <strong>{c.title}</strong>
                            <small>
                              {c.messages.length}
                              {t(" messages ·")}{" "}
                              {new Date(c.updatedAt).toLocaleDateString(locale)}
                            </small>
                          </div>
                          <button
                            className="icon"
                            aria-label={interpolate(
                              t("Delete {name}"),
                              c.title === "New chat" ? t("New chat") : c.title,
                            )}
                            disabled={working}
                            onClick={() => void remove(c.id)}
                          >
                            <Trash2 size={17} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
            {view === "appearance" && (
              <section
                className="settings-section"
                aria-labelledby="appearance-title"
              >
                <h2 id="appearance-title">{t("Appearance")}</h2>
                <p className="subtitle">
                  {t("Choose how Luma Chat looks on this device.")}
                </p>
                <div className="card">
                  <PreferenceFields {...preferences} fieldClassName="field" />
                  <label className="check"><input type="checkbox" checked={virtualExperiment} disabled={working} onChange={(event) => onVirtualExperiment(event.target.checked)} /> {t("Experimental long conversation mode")}</label>
                  <p className="hint">{t("For this tab only, including reloads; starts at 200 messages. Inactive views are released after scrolling; open previews and other active views stay protected. Selecting text pauses virtual mode; replies turn it off. Use full mode for screen readers and browser Find.")}</p>
                </div>
              </section>
            )}
          </section>
  );
}
