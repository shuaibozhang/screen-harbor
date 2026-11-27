import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  TriangleWarning,
  ArrowLeft,
  VideoPlay,
  Folder,
  FolderOpen,
  History,
  ChevronRight,
  Layers,
  Microphone,
  Minus,
  VolumeHigh,
  Tuning2,
  Maximize,
  Trash2,
  X,
} from "reicon-react";
import type { AppSnapshot, AudioInputSnapshot, InterruptedRecording, OutputStatus, RecentRecording } from "./domain";
import { Picker, type PickerOption } from "./Picker";
import { isTauriRuntime } from "./bridge";
import { localizeRelativeTime, useI18n } from "./i18n";
import screenHarborMark from "../../../src-tauri/icons/app-icon.svg";
import "./home-screen.css";

interface HomeScreenProps {
  snapshot: AppSnapshot;
  alert: string | null;
  savingOutput: boolean;
  onChangeOutput: (patch: Partial<Pick<AppSnapshot, "mainFormat" | "captureFps" | "outputResolution">>) => void;
  savingAudio: "microphone" | "systemAudio" | null;
  savingPreview: boolean;
  changingSaveDirectory: boolean;
  showAllRecordings: boolean;
  openingRecording: string | null;
  deletingRecordings: boolean;
  removingRecordingIds: Set<string>;
  removingInterruptedId: string | null;
  onOpenSettings: () => void;
  onStartSelection: () => void;
  onChangeSaveDirectory: () => void;
  onChangeAudio: (source: "microphone" | "systemAudio", enabled: boolean, deviceId?: string) => void;
  onTogglePreview: (enabled: boolean) => void;
  onShowAllRecordings: (visible: boolean) => void;
  onRequestRecordingDeletion: (recordingIds: string[]) => void;
  onOpenRecordingLocation: (recordingId: string) => void;
  onOpenInterruptedLocation: (recordingId: string) => void;
  onRequestInterruptedDeletion: (recording: InterruptedRecording) => void;
}

function OutputPicker({ label, value, choices, unit, disabled, onChange }: {
  label: string;
  value: string;
  choices: string[];
  unit?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const options: PickerOption[] = choices.map(choice => ({ value: choice, label: choice }));
  if (!choices.includes(value)) options.unshift({ value, label: value, disabled: true });
  return <Picker variant="output" {...{ label, value, options, unit, disabled, onChange }} />;
}

function DevicePicker({ input, label, missingDevice, disabled, onChange }: {
  input: AudioInputSnapshot;
  label: string;
  missingDevice: string;
  disabled: boolean;
  onChange: (id?: string) => void;
}) {
  const { t } = useI18n();
  const defaultLabel = t("系统默认") + (input.devices.some(device => device.isDefault) ? "" : t("（当前不可用）"));
  const options = [{ value: "", label: defaultLabel }];
  if (input.selectedDeviceId && !input.devices.some(device => device.id === input.selectedDeviceId)) {
    options.push({ value: input.selectedDeviceId, label: missingDevice });
  }
  options.push(...input.devices.map(device => ({
    value: device.id, label: device.name + (device.isDefault ? t("（当前默认）") : ""),
  })));
  return <Picker variant="device" label={label} value={input.selectedDeviceId ?? ""} options={options}
    disabled={disabled} onChange={value => onChange(value || undefined)} />;
}

function formatLabel(format: AppSnapshot["previewFormat"]) {
  if (format === "webm") return "WebM";
  if (format === "animated_webp") return "WebP";
  return "MP4";
}

function formatDuration(seconds: number | undefined, t: (source: string) => string) {
  if (seconds === undefined) return t("时长未知");
  const wholeSeconds = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = wholeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function formatFileSize(bytes: number) {
  const mebibytes = bytes / (1024 ** 2);
  return mebibytes >= 1024
    ? `${(mebibytes / 1024).toFixed(1)} GB`
    : `${Math.max(mebibytes, 0.1).toFixed(1)} MB`;
}

function DiskCapacity({ available, total }: { available?: number | null; total?: number | null }) {
  const { t, locale } = useI18n();
  if (available == null) return <small className="disk-capacity">{t("容量暂不可用")}</small>;
  const format = (bytes: number) => {
    const unit = bytes >= 1e12 ? "TB" : bytes >= 1e9 ? "GB" : "MB";
    const divisor = unit === "TB" ? 1e12 : unit === "GB" ? 1e9 : 1e6;
    return (bytes / divisor).toLocaleString(locale, { maximumFractionDigits: unit === "TB" ? 2 : 1 }) + " " + unit;
  };
  const fraction = total != null && total > 0 ? Math.min(1, available / total) : null;
  return <small className="disk-capacity">
    {fraction != null && <svg className="capacity-dial" viewBox="0 0 30 18" aria-hidden="true">
      <path d="M3 15a12 12 0 0 1 24 0" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M3 15a12 12 0 0 1 .59-3.71" fill="none" stroke="#d5a276" strokeWidth="2" />
      <path className="capacity-needle" d="M15 15H5" fill="none" stroke="currentColor" strokeWidth="1.8"
        style={{ transform: `rotate(${fraction * 180}deg)` }} />
      <circle cx="15" cy="15" r="1.8" fill="currentColor" />
    </svg>}
    {t("可用 {free}", { free: format(available) })}
    {fraction != null && total != null && " · " + t("共 {total}", { total: format(total) })}
  </small>;
}

function previewStatusLabel(status: OutputStatus, t: (source: string) => string) {
  if (status === "completed") return t("轻量预览已生成");
  if (status === "processing") return t("正在生成轻量预览");
  if (status === "failed") return t("轻量预览生成失败");
  if (status === "pending") return t("轻量预览等待处理");
  return t("仅高清母版");
}

async function runWindowAction(action: "minimize" | "maximize" | "close") {
  if (!isTauriRuntime()) return;
  const appWindow = getCurrentWindow();
  if (action === "minimize") await appWindow.minimize();
  if (action === "maximize") await appWindow.toggleMaximize();
  if (action === "close") await appWindow.close();
}

function RecordingThumbnail({ recording }: { recording: RecentRecording }) {
  const { t } = useI18n();
  return (
    <span className="home-recording-thumbnail">
      {recording.coverStatus === "completed" && recording.coverPath
        ? <img src={convertFileSrc(recording.coverPath)} alt="" />
        : <VideoPlay size={24} />}
      <small>{formatDuration(recording.durationSeconds, t)}</small>
    </span>
  );
}

export function HomeScreen({
  snapshot,
  alert,
  savingOutput,
  onChangeOutput,
  savingAudio,
  savingPreview,
  changingSaveDirectory,
  showAllRecordings,
  openingRecording,
  deletingRecordings,
  removingRecordingIds,
  removingInterruptedId,
  onOpenSettings,
  onStartSelection,
  onChangeSaveDirectory,
  onChangeAudio,
  onTogglePreview,
  onShowAllRecordings,
  onRequestRecordingDeletion,
  onOpenRecordingLocation,
  onOpenInterruptedLocation,
  onRequestInterruptedDeletion,
}: HomeScreenProps) {
  const { locale, t } = useI18n();
  const canConfigure = snapshot.recordingState === "idle" && !savingOutput;
  const resolution = snapshot.outputResolution;
  const resolutionText = resolution.mode === "native" ? t("原始")
    : resolution.width === 1920 && resolution.height === 1080 ? "1080p"
    : resolution.width === 1280 && resolution.height === 720 ? "720p"
    : `${resolution.width} × ${resolution.height}`;

  return (
    <main className="shell home-shell">
      <header
        className="app-titlebar"
        data-tauri-drag-region
        onDoubleClick={() => void runWindowAction("maximize")}
      >
        <div className="app-brand" data-tauri-drag-region>
          <img className="app-brand-mark" src={screenHarborMark} alt="" draggable={false} />
          <span className="app-brand-name" data-tauri-drag-region>ScreenHarbor</span>
        </div>
        <div className="window-actions" onDoubleClick={(event) => event.stopPropagation()}>
          <button type="button" aria-label={t("最近录制")} title={t("最近录制")} aria-pressed={showAllRecordings} onClick={() => onShowAllRecordings(!showAllRecordings)}><History size={18} /></button>
          <button type="button" aria-label={t("打开设置")} title={t("打开设置")} disabled={savingOutput} onClick={onOpenSettings}><Tuning2 size={18} /></button>
          <button type="button" aria-label={t("最小化")} onClick={() => void runWindowAction("minimize")}><Minus size={18} /></button>
          <button type="button" aria-label={t("最大化或还原")} onClick={() => void runWindowAction("maximize")}><Maximize size={15} /></button>
          <button className="window-close" type="button" aria-label={t("关闭")} onClick={() => void runWindowAction("close")}><X size={19} /></button>
        </div>
      </header>

      <div className="home-scroll">
        {alert && <div className="home-alert" role="alert">{t(alert)}</div>}

        {!showAllRecordings && <>
        <div className="output-pickers">
          <OutputPicker label={t("视频格式")} value={formatLabel(snapshot.mainFormat)} choices={["MP4", "WebM"]}
            disabled={!canConfigure} onChange={value => onChangeOutput({ mainFormat: value === "MP4" ? "mp4" : "webm" })} />
          <OutputPicker label={t("录制帧率")} value={String(snapshot.captureFps)} choices={snapshot.supportedCaptureFps.map(String)} unit="fps"
            disabled={!canConfigure} onChange={value => onChangeOutput({ captureFps: Number(value) })} />
          <OutputPicker label={t("分辨率")} value={resolutionText} choices={[t("原始"), "1080p", "720p"]}
            disabled={!canConfigure} onChange={value => onChangeOutput({ outputResolution: value === t("原始") ? { mode: "native" }
              : value === "1080p" ? { mode: "fitWithin", width: 1920, height: 1080 } : { mode: "fitWithin", width: 1280, height: 720 } })} />
        </div>
        <section className="home-section" aria-labelledby="audio-heading">
          <h1 id="audio-heading">{t("声音")}</h1>
          <div className="preference-list">
            <div className="preference-row audio-preference-row">
              <span className="preference-icon"><Microphone size={20} /></span>
              <strong className="audio-label">{t("麦克风")}</strong>
              <DevicePicker input={snapshot.microphone} label={t("选择麦克风")}
                missingDevice={t("之前选择的麦克风（当前不可用）")} disabled={savingAudio !== null || !canConfigure}
                onChange={id => onChangeAudio("microphone", snapshot.microphone.enabled, id)} />
              <button
                className={snapshot.microphone.enabled ? "sage-switch enabled" : "sage-switch"}
                type="button"
                role="switch"
                aria-label={t("录制麦克风")}
                aria-checked={snapshot.microphone.enabled}
                disabled={(!snapshot.microphone.available && !snapshot.microphone.enabled) || savingAudio !== null || !canConfigure}
                onClick={() => onChangeAudio("microphone", !snapshot.microphone.enabled, snapshot.microphone.selectedDeviceId)}
              ><span /></button>
            </div>
            <div className="preference-row audio-preference-row">
              <span className="preference-icon"><VolumeHigh size={20} /></span>
              <strong className="audio-label">{t("系统声音")}</strong>
              <DevicePicker input={snapshot.systemAudio} label={t("选择系统声音输出设备")}
                missingDevice={t("之前选择的输出设备（当前不可用）")} disabled={savingAudio !== null || !canConfigure}
                onChange={id => onChangeAudio("systemAudio", snapshot.systemAudio.enabled, id)} />
              <button
                className={snapshot.systemAudio.enabled ? "sage-switch enabled" : "sage-switch"}
                type="button"
                role="switch"
                aria-label={t("录制系统声音")}
                aria-checked={snapshot.systemAudio.enabled}
                disabled={(!snapshot.systemAudio.available && !snapshot.systemAudio.enabled) || savingAudio !== null || !canConfigure}
                onClick={() => onChangeAudio("systemAudio", !snapshot.systemAudio.enabled, snapshot.systemAudio.selectedDeviceId)}
              ><span /></button>
            </div>
          </div>
        </section>

        <section className="home-section" aria-labelledby="file-heading">
          <h1 id="file-heading">{t("文件")}</h1>
          <div className="preference-row">
            <Folder size={18} /><span>{t("保存位置")}</span>
            <div className="save-location"><button type="button" className="save-path" title={snapshot.saveDirectory} aria-label={t("更改") + " · " + snapshot.saveDirectory}
              disabled={changingSaveDirectory || !canConfigure} onClick={onChangeSaveDirectory}>
              <span>{changingSaveDirectory ? t("选择中…") : snapshot.saveDirectory}</span><ChevronRight size={14} />
            </button>
              <DiskCapacity available={snapshot.saveDirectoryAvailableBytes} total={snapshot.saveDirectoryTotalBytes} />
            </div>
          </div>
          <div className="preference-row">
            <Layers size={18} /><span>{t("生成轻量预览")}</span>
            <button type="button" className={`sage-switch ${snapshot.previewEnabled ? "enabled" : ""}`}
              role="switch" aria-checked={snapshot.previewEnabled} aria-label={t("生成轻量预览和封面")}
              disabled={savingPreview || !canConfigure} onClick={() => onTogglePreview(!snapshot.previewEnabled)}><span /></button>
          </div>
        </section>
        </>}

        {snapshot.interruptedRecordings.length > 0 && (
          <section className="home-section interrupted-section" aria-labelledby="interrupted-heading">
            <h1 id="interrupted-heading">{t("未完成录制")}</h1>
            <p className="section-note"><TriangleWarning size={16} />{t("异常退出留下的文件已原样保留，可打开位置检查或移入回收站。")}</p>
            <div className="preference-list">
              {snapshot.interruptedRecordings.map((recording) => (
                <div className={`interrupted-row${removingInterruptedId === recording.id ? " removing" : ""}`} key={recording.id}>
                  <VideoPlay size={25} />
                  <span className="preference-copy"><strong>{recording.name}</strong><small>{localizeRelativeTime(locale, recording.createdLabel)} · {formatFileSize(recording.fileSizeBytes)}</small></span>
                  <button className="row-tool" type="button" onClick={() => onOpenInterruptedLocation(recording.id)}><FolderOpen size={16} />{t("打开位置")}</button>
                  <button className="row-icon-action danger" type="button" aria-label={t("删除未完成录制 {name}", { name: recording.name })} onClick={() => onRequestInterruptedDeletion(recording)}><Trash2 size={17} /></button>
                </div>
              ))}
            </div>
          </section>
        )}

        {showAllRecordings && <section className="home-section recent-section" aria-labelledby="recent-heading">
          <div className="home-section-heading">
            <h1 id="recent-heading">{t("最近录制")}</h1>
            <button className="text-action" type="button" onClick={() => onShowAllRecordings(false)}><ArrowLeft size={15} />{t("返回")}</button>
          </div>

          {snapshot.recentRecordings.length === 0 ? (
            <div className="home-empty"><History size={26} /><span><strong>{t("还没有录制")}</strong><small>{t("完成的内容会出现在这里")}</small></span></div>
          ) : (
            <div className="home-recording-list">
              {snapshot.recentRecordings.map((recording) => (
                <article className={`home-recording${removingRecordingIds.has(recording.id) ? " removing" : ""}`} key={recording.id}>
                  <RecordingThumbnail recording={recording} />
                  <div className="recording-copy">
                    <strong title={recording.name}>{recording.name}</strong>
                    <span className="recording-meta">
                      <span>{formatLabel(recording.mainFormat)}</span>
                      <span>{localizeRelativeTime(locale, recording.createdLabel)}</span>
                    </span>
                    <small data-status={recording.previewStatus}>{previewStatusLabel(recording.previewStatus, t)}</small>
                  </div>
                  <div className="recording-actions">
                    <button className="row-icon-action" aria-label={t("打开 {name} 所在文件夹", { name: recording.name })} title={t("打开所在文件夹")} disabled={openingRecording !== null} onClick={() => onOpenRecordingLocation(recording.id)}><FolderOpen size={17} /></button>
                    <button className="row-icon-action danger recording-remove" aria-label={t("删除 {name}", { name: recording.name })} title={t("移入回收站")} disabled={deletingRecordings} onClick={() => onRequestRecordingDeletion([recording.id])}><Trash2 size={15} /></button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>}
      </div>

      <footer className="home-footer">
        <button className="record-button" type="button" disabled={!canConfigure} onClick={onStartSelection}>
          {t(canConfigure ? "开始录屏" : "录制进行中")}
          <img src={screenHarborMark} className="record-key" alt="" draggable={false} />
        </button>
      </footer>
    </main>
  );
}
