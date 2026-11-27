import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Layers,
  Trash2,
  VideoPlay,
  X,
} from "reicon-react";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "./bridge";
import { HomeScreen } from "./HomeScreen";
import { Picker } from "./Picker";
import { useI18n } from "./i18n";
import { useAppStore } from "./store";
import type { AppSnapshot, DisplayChangeEvent, FinalizationEvent, InterruptedRecording, MainFormat, VideoQuality, OutputFormat, OutputResolution, RecordingState } from "./domain";
import "./styles.css";

type ResolutionChoice = "native" | "1080p" | "720p";
type PreviewResolutionChoice = "480p" | "360p" | "240p";

function sizeOption<V extends string>(value: V) { return { value, label: value }; }
function fpsOption(fps: number) { return { value: String(fps), label: `${fps} fps` }; }

function waitForRemovalTransition() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  return new Promise<void>((resolve) => window.setTimeout(resolve, 200));
}

function resolutionChoice(resolution: OutputResolution): ResolutionChoice {
  if (resolution.mode === "native") return "native";
  if (resolution.width === 1920 && resolution.height === 1080) return "1080p";
  if (resolution.width === 1280 && resolution.height === 720) return "720p";
  return "native";
}

function outputResolution(choice: ResolutionChoice): OutputResolution {
  if (choice === "native") return { mode: "native" };
  if (choice === "1080p") return { mode: "fitWithin", width: 1920, height: 1080 };
  return { mode: "fitWithin", width: 1280, height: 720 };
}

function previewResolutionChoice(resolution: OutputResolution): PreviewResolutionChoice {
  if (resolution.mode === "fitWithin") {
    if (resolution.width === 854 && resolution.height === 480) return "480p";
    if (resolution.width === 640 && resolution.height === 360) return "360p";
    if (resolution.width === 426 && resolution.height === 240) return "240p";
  }
  return "480p";
}

function previewResolution(choice: PreviewResolutionChoice): OutputResolution {
  if (choice === "480p") return { mode: "fitWithin", width: 854, height: 480 };
  if (choice === "360p") return { mode: "fitWithin", width: 640, height: 360 };
  return { mode: "fitWithin", width: 426, height: 240 };
}

function sameResolution(left: OutputResolution, right: OutputResolution) {
  return left.mode === right.mode
    && (left.mode === "native" || (
      right.mode === "fitWithin"
      && left.width === right.width
      && left.height === right.height
    ));
}

export function App() {
  const { locale, setLocale, t } = useI18n();
  const { snapshot, loading, error, hydrate, startSelection, updateOutputSettings, updateAudioInput, updatePreviewEnabled, updateRecordingPreferences, updateSaveDirectory } = useAppStore();
  const [finalizationError, setFinalizationError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftFps, setDraftFps] = useState(30);
  const [draftResolution, setDraftResolution] = useState<ResolutionChoice>("native");
  const [draftMainFormat, setDraftMainFormat] = useState<MainFormat>("mp4");
  const [draftMainQuality, setDraftMainQuality] = useState<VideoQuality>("balanced");
  const [draftPreviewFormat, setDraftPreviewFormat] = useState<OutputFormat>("mp4");
  const [draftPreviewResolution, setDraftPreviewResolution] = useState<PreviewResolutionChoice>("480p");
  const [draftPreviewFps, setDraftPreviewFps] = useState(15);
  const [draftCountdownEnabled, setDraftCountdownEnabled] = useState(false);
  const [draftCountdownSeconds, setDraftCountdownSeconds] = useState(3);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingAudio, setSavingAudio] = useState<"microphone" | "systemAudio" | null>(null);
  const [savingPreview, setSavingPreview] = useState(false);
  const [showAllRecordings, setShowAllRecordings] = useState(false);
  const [openingRecording, setOpeningRecording] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ ids: string[]; names: string[] } | null>(null);
  const [deletingRecordings, setDeletingRecordings] = useState(false);
  const [removingRecordingIds, setRemovingRecordingIds] = useState<Set<string>>(new Set());
  const [changingSaveDirectory, setChangingSaveDirectory] = useState(false);
  const [interruptedDeleteConfirmation, setInterruptedDeleteConfirmation] = useState<InterruptedRecording | null>(null);
  const [deletingInterrupted, setDeletingInterrupted] = useState(false);
  const [removingInterruptedId, setRemovingInterruptedId] = useState<string | null>(null);
  const suppressLibraryRefresh = useRef(false);

  useEffect(() => {
    void hydrate();
    if (!isTauriRuntime()) return;
    let unlistenState: (() => void) | undefined;
    let unlistenFinalization: (() => void) | undefined;
    let unlistenLibrary: (() => void) | undefined;
    let unlistenDisplays: (() => void) | undefined;
    let unlistenShortcutError: (() => void) | undefined;
    let disposed = false;
    void listen<RecordingState>("recording://state-changed", (event) => {
      if (event.payload === "completed" || event.payload === "idle") {
        void hydrate();
      }
    }).then((dispose) => {
      if (disposed) dispose();
      else unlistenState = dispose;
    });
    void listen<FinalizationEvent>("recording://finalized", (event) => {
      if (!event.payload.success) {
        setFinalizationError(event.payload.error ?? t("录制文件保存失败。"));
      } else {
        setFinalizationError(null);
      }
      void hydrate();
    }).then((dispose) => {
      if (disposed) dispose();
      else unlistenFinalization = dispose;
    });
    void listen("recording://library-changed", () => {
      if (!suppressLibraryRefresh.current) void hydrate();
    }).then((dispose) => {
      if (disposed) dispose();
      else unlistenLibrary = dispose;
    });
    void listen<DisplayChangeEvent>("display://changed", (event) => {
      if (event.payload.selectionCancelled) {
        setFinalizationError(t("显示器配置发生变化，本轮框选已安全取消。请重新开始框选。"));
      }
      void hydrate();
    }).then((dispose) => {
      if (disposed) dispose();
      else unlistenDisplays = dispose;
    });
    void listen<string>("recording://shortcut-error", (event) => {
      setFinalizationError(t("快捷键无法开始框选：{error}", { error: event.payload }));
      void hydrate();
    }).then((dispose) => {
      if (disposed) dispose();
      else unlistenShortcutError = dispose;
    });
    return () => {
      disposed = true;
      unlistenState?.();
      unlistenFinalization?.();
      unlistenLibrary?.();
      unlistenDisplays?.();
      unlistenShortcutError?.();
    };
  }, [hydrate, t]);

  useEffect(() => {
    const refreshLibrary = () => void hydrate();
    window.addEventListener("focus", refreshLibrary);
    return () => window.removeEventListener("focus", refreshLibrary);
  }, [hydrate]);

  if (loading) {
    return <main className="shell loading">{t("正在准备 ScreenHarbor…")}</main>;
  }

  if (!snapshot) {
    return (
      <main className="shell loading">
        <div className="startup-error" role="alert">
          <strong>{t("ScreenHarbor 初始化失败")}</strong>
          <span>{error ?? t("无法读取应用状态。")}</span>
          <button type="button" onClick={() => void hydrate()}>{t("重新加载")}</button>
        </div>
      </main>
    );
  }

  const openSettings = () => {
    setDraftMainFormat(snapshot.mainFormat);
    setDraftMainQuality(snapshot.mainQuality);
    setDraftFps(snapshot.captureFps);
    const choice = resolutionChoice(snapshot.outputResolution);
    setDraftResolution(choice);
    setDraftPreviewFormat(snapshot.previewFormat);
    setDraftPreviewFps(snapshot.previewFps);
    const previewChoice = previewResolutionChoice(snapshot.previewResolution);
    setDraftPreviewResolution(previewChoice);
    setDraftCountdownEnabled(snapshot.countdownEnabled);
    setDraftCountdownSeconds(snapshot.countdownSeconds);
    setSettingsOpen(true);
  };

  const changeSaveDirectory = async () => {
    setChangingSaveDirectory(true);
    try {
      await updateSaveDirectory();
    } catch {
      // The store exposes the native validation error in the page-level alert.
    } finally {
      setChangingSaveDirectory(false);
    }
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      await updateOutputSettings(
        draftFps,
        outputResolution(draftResolution),
        draftPreviewFormat,
        previewResolution(draftPreviewResolution),
        draftPreviewFps,
        draftMainFormat,
        draftMainQuality,
      );
      await updateRecordingPreferences(draftCountdownEnabled, draftCountdownSeconds);
      setSettingsOpen(false);
    } catch {
      // The store exposes the backend error in the main alert.
    } finally {
      setSavingSettings(false);
    }
  };

  const changeHomeOutput = async (patch: Partial<Pick<AppSnapshot, "mainFormat" | "captureFps" | "outputResolution">>) => {
    const fps = patch.captureFps ?? snapshot.captureFps;
    setSavingSettings(true);
    try {
      await updateOutputSettings(fps, patch.outputResolution ?? snapshot.outputResolution,
        snapshot.previewFormat, snapshot.previewResolution, Math.min(snapshot.previewFps, fps),
        patch.mainFormat ?? snapshot.mainFormat, snapshot.mainQuality);
    } catch {
      // The store displays the native error in the home alert.
    } finally {
      setSavingSettings(false);
    }
  };

  const exceedsMonitorRefresh = snapshot.monitorRefreshRateHz !== undefined
    && draftFps > snapshot.monitorRefreshRateHz + 1;
  const draftOutputResolution = outputResolution(draftResolution);
  const draftPreviewOutputResolution = previewResolution(draftPreviewResolution);
  const settingsUnchanged = draftMainFormat === snapshot.mainFormat
    && draftMainQuality === snapshot.mainQuality
    && draftFps === snapshot.captureFps
    && sameResolution(draftOutputResolution, snapshot.outputResolution)
    && draftPreviewFormat === snapshot.previewFormat
    && sameResolution(draftPreviewOutputResolution, snapshot.previewResolution)
    && draftPreviewFps === snapshot.previewFps
    && draftCountdownEnabled === snapshot.countdownEnabled
    && draftCountdownSeconds === snapshot.countdownSeconds;

  const updateAudio = async (source: "microphone" | "systemAudio", enabled: boolean, deviceId?: string) => {
    setSavingAudio(source);
    try {
      await updateAudioInput(source, enabled, deviceId);
    } finally {
      setSavingAudio(null);
    }
  };

  const togglePreview = async (enabled: boolean) => {
    setSavingPreview(true);
    try {
      await updatePreviewEnabled(enabled);
    } finally {
      setSavingPreview(false);
    }
  };

  const openRecordingLocation = async (recordingId: string) => {
    setOpeningRecording(recordingId);
    try {
      await invoke("open_recording_location", { recordingId });
      setFinalizationError(null);
    } catch (openError) {
      setFinalizationError(String(openError));
      await hydrate();
    } finally {
      setOpeningRecording(null);
    }
  };

  const requestRecordingDeletion = (ids: string[]) => {
    const recordings = snapshot.recentRecordings.filter((recording) => ids.includes(recording.id));
    if (recordings.length !== ids.length) {
      setFinalizationError(t("部分录制已经不在当前录制库中，请刷新后重试。"));
      return;
    }
    setDeleteConfirmation({ ids, names: recordings.map((recording) => recording.name) });
  };

  const confirmRecordingDeletion = async () => {
    if (!deleteConfirmation) return;
    const deletedIds = [...deleteConfirmation.ids];
    setDeletingRecordings(true);
    suppressLibraryRefresh.current = true;
    try {
      await invoke("delete_recordings", { recordingIds: deletedIds });
      setDeleteConfirmation(null);
      setFinalizationError(null);
      setRemovingRecordingIds(new Set(deletedIds));
      await waitForRemovalTransition();
      await hydrate();
    } catch (deleteError) {
      setFinalizationError(String(deleteError));
    } finally {
      suppressLibraryRefresh.current = false;
      setRemovingRecordingIds(new Set());
      setDeletingRecordings(false);
    }
  };

  const openInterruptedLocation = async (recordingId: string) => {
    try {
      await invoke("open_interrupted_recording_location", { recordingId });
      setFinalizationError(null);
    } catch (openError) {
      setFinalizationError(String(openError));
      await hydrate();
    }
  };

  const confirmInterruptedDeletion = async () => {
    if (!interruptedDeleteConfirmation) return;
    const deletedId = interruptedDeleteConfirmation.id;
    setDeletingInterrupted(true);
    suppressLibraryRefresh.current = true;
    try {
      await invoke("delete_interrupted_recording", {
        recordingId: deletedId,
      });
      setInterruptedDeleteConfirmation(null);
      setFinalizationError(null);
      setRemovingInterruptedId(deletedId);
      await waitForRemovalTransition();
      await hydrate();
    } catch (deleteError) {
      setFinalizationError(String(deleteError));
    } finally {
      suppressLibraryRefresh.current = false;
      setRemovingInterruptedId(null);
      setDeletingInterrupted(false);
    }
  };

  return (
    <>
      <HomeScreen
        snapshot={snapshot}
        savingOutput={savingSettings}
        onChangeOutput={changeHomeOutput}
        alert={error ?? finalizationError}
        savingAudio={savingAudio}
        savingPreview={savingPreview}
        changingSaveDirectory={changingSaveDirectory}
        showAllRecordings={showAllRecordings}
        openingRecording={openingRecording}
        deletingRecordings={deletingRecordings}
        removingRecordingIds={removingRecordingIds}
        removingInterruptedId={removingInterruptedId}
        onOpenSettings={openSettings}
        onStartSelection={() => void startSelection()}
        onChangeSaveDirectory={() => void changeSaveDirectory()}
        onChangeAudio={(source, enabled, deviceId) => void updateAudio(source, enabled, deviceId)}
        onTogglePreview={(enabled) => void togglePreview(enabled)}
        onShowAllRecordings={setShowAllRecordings}
        onRequestRecordingDeletion={requestRecordingDeletion}
        onOpenRecordingLocation={(recordingId) => void openRecordingLocation(recordingId)}
        onOpenInterruptedLocation={(recordingId) => void openInterruptedLocation(recordingId)}
        onRequestInterruptedDeletion={setInterruptedDeleteConfirmation}
      />
      {deleteConfirmation && (
        <div className="settings-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !deletingRecordings) setDeleteConfirmation(null);
        }}>
          <section className="delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-description">
            <span className="delete-dialog-icon"><Trash2 size={22} /></span>
            <h2 id="delete-title">{t("移入 Windows 回收站？")}</h2>
            <p id="delete-description">{t("{name}及其母版、预览和两张封面会一起移入回收站，之后仍可恢复。", { name: deleteConfirmation.ids.length === 1 ? deleteConfirmation.names[0] : t("{count} 条录制", { count: deleteConfirmation.ids.length }) })}</p>
            <footer>
              <button type="button" disabled={deletingRecordings} onClick={() => setDeleteConfirmation(null)}>{t("取消")}</button>
              <button className="delete-confirm" type="button" disabled={deletingRecordings} onClick={() => void confirmRecordingDeletion()}>{t(deletingRecordings ? "正在移动…" : "移入回收站")}</button>
            </footer>
          </section>
        </div>
      )}
      {interruptedDeleteConfirmation && (
        <div className="settings-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !deletingInterrupted) setInterruptedDeleteConfirmation(null);
        }}>
          <section className="delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="interrupted-delete-title" aria-describedby="interrupted-delete-description">
            <span className="delete-dialog-icon"><Trash2 size={22} /></span>
            <h2 id="interrupted-delete-title">{t("移除未完成录制？")}</h2>
            <p id="interrupted-delete-description">{t("{name} 尚未形成可播放 MP4，其整个录制组会移入 Windows 回收站，之后仍可恢复。", { name: interruptedDeleteConfirmation.name })}</p>
            <footer>
              <button type="button" disabled={deletingInterrupted} onClick={() => setInterruptedDeleteConfirmation(null)}>{t("取消")}</button>
              <button className="delete-confirm" type="button" disabled={deletingInterrupted} onClick={() => void confirmInterruptedDeletion()}>{t(deletingInterrupted ? "正在移动…" : "移入回收站")}</button>
            </footer>
          </section>
        </div>
      )}
      {settingsOpen && (
        <div className="settings-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingSettings) setSettingsOpen(false);
        }}>
          <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <header>
              <h2 id="settings-title">{t("录制设置")}</h2>
              <button className="icon-button" aria-label={t("关闭设置")} disabled={savingSettings} onClick={() => setSettingsOpen(false)}><X size={18} /></button>
            </header>
            <div className="settings-body">
              <div className="general-settings">
                <div><span>{t("语言")}</span>
                  <Picker variant="setting" label={t("语言")} value={locale} disabled={savingSettings}
                    options={[{ value: "zh-CN", label: "简体中文" }, { value: "en", label: "English" }]} onChange={setLocale} />
                </div>
                <div><span>{t("开始倒计时")}</span>
                  <Picker variant="setting" label={t("开始倒计时")} value={draftCountdownEnabled ? String(draftCountdownSeconds) : "off"}
                    disabled={savingSettings} options={[{ value: "off", label: t("不启用") }, ...[3, 5, 10].map(seconds => ({ value: String(seconds), label: t("{seconds} 秒", { seconds }) }))]}
                    onChange={value => {
                      setDraftCountdownEnabled(value !== "off");
                      if (value !== "off") setDraftCountdownSeconds(Number(value));
                    }} />
                </div>
              </div>
              <table className="output-settings">
                <thead><tr><td /><th scope="col"><span><VideoPlay size={16} />{t("主视频")}</span></th><th scope="col"><span><Layers size={16} />{t("轻量预览")}</span></th></tr></thead>
                <tbody>
                  <tr><th scope="row">{t("格式")}</th>
                    <td><Picker variant="setting" label={t("主视频") + " · " + t("格式")} value={draftMainFormat} disabled={savingSettings}
                      options={[{ value: "mp4", label: "MP4" }, { value: "webm", label: "WebM" }]} onChange={setDraftMainFormat}
                      hint={t(draftMainFormat === "mp4" ? "兼容常见设备和播放器" : "适合网页播放，录制结束后需要额外处理时间")} /></td>
                    <td><Picker variant="setting" label={t("轻量预览") + " · " + t("格式")} value={draftPreviewFormat} disabled={savingSettings}
                      options={[{ value: "mp4", label: "MP4" }, { value: "webm", label: "WebM" }, { value: "animated_webp", label: "WebP" }]} onChange={setDraftPreviewFormat}
                      hint={t(draftPreviewFormat === "mp4" ? "H.264 + AAC，兼容性最好" : draftPreviewFormat === "webm" ? "VP9 + Opus，通常文件更小" : "动态图片，无音频")} /></td>
                  </tr>
                  <tr><th scope="row">{t("分辨率")}</th>
                    <td><Picker variant="setting" label={t("主视频") + " · " + t("分辨率")} value={draftResolution} disabled={savingSettings}
                      options={[{ value: "native", label: t("原始") }, sizeOption("1080p"), sizeOption("720p")]} onChange={setDraftResolution}
                      hint={draftResolution === "native" ? t("保留原始分辨率") : t("最高 {size}", { size: draftResolution === "1080p" ? "1920×1080" : "1280×720" })} /></td>
                    <td><Picker variant="setting" label={t("轻量预览") + " · " + t("分辨率")} value={draftPreviewResolution} disabled={savingSettings}
                      options={([ "480p", "360p", "240p" ] as const).map(sizeOption)} onChange={setDraftPreviewResolution}
                      hint={t("最高 {size}", { size: draftPreviewResolution === "480p" ? "854×480" : draftPreviewResolution === "360p" ? "640×360" : "426×240" })} /></td>
                  </tr>
                  <tr><th scope="row">{t("帧率")}</th>
                    <td><Picker variant="setting" label={t("主视频") + " · " + t("帧率")} value={String(draftFps)} disabled={savingSettings}
                      options={snapshot.supportedCaptureFps.map(fpsOption)} onChange={value => {
                        const fps = Number(value);
                        setDraftFps(fps);
                        if (draftPreviewFps > fps) setDraftPreviewFps(fps);
                      }} /></td>
                    <td><Picker variant="setting" label={t("轻量预览") + " · " + t("帧率")} value={String(draftPreviewFps)} disabled={savingSettings}
                      options={snapshot.supportedPreviewFps.filter(fps => fps <= draftFps).map(fpsOption)} onChange={value => setDraftPreviewFps(Number(value))} /></td>
                  </tr>
                  <tr><th scope="row">{t("视频画质")}</th>
                    <td><Picker variant="setting" label={t("视频画质")} value={draftMainQuality} disabled={savingSettings}
                      options={[{ value: "low", label: t("低画质") }, { value: "balanced", label: t("平衡") }, { value: "high", label: t("高画质") }]} onChange={setDraftMainQuality}
                      hint={t(draftMainQuality === "low" ? "文件更小，适合快速分享" : draftMainQuality === "balanced" ? "兼顾清晰度与文件大小，适合日常网页使用" : "优先保留细节，文件更大")} /></td>
                    <td className="not-applicable"><span title={t("不适用")} aria-label={t("不适用")}>—</span></td>
                  </tr>
                </tbody>
              </table>
              <p className="display-note">
                {snapshot.monitorRefreshRateHz !== undefined ? t("当前屏幕 {hz} Hz", { hz: snapshot.monitorRefreshRateHz }) : t("未读取到屏幕刷新率")}
                {" · "}{t("推荐 {fps} fps", { fps: snapshot.recommendedCaptureFps })}
              </p>
              {exceedsMonitorRefresh && <p className="fps-warning" role="status">{t("该帧率高于当前屏幕刷新率，视频仍会按 {fps} FPS 输出，但可能包含重复帧并增加文件大小。", { fps: draftFps })}</p>}
            </div>
            <footer>
              <button disabled={savingSettings} onClick={() => setSettingsOpen(false)}>{t("取消")}</button>
              <button className="settings-save" disabled={savingSettings || settingsUnchanged} onClick={() => void saveSettings()}>
                {t(savingSettings ? "保存中…" : "保存设置")}
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
