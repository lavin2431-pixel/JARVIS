import React, { useRef } from 'react';
import { FileText, Cpu, FileSpreadsheet, MoreHorizontal, Cloud, CloudOff } from 'lucide-react';
import { audioManager } from '../utils/audio';

interface FileAccessCardProps {
  memoryCount: number;
  cloudUserEmail?: string | null;
  lastSavedMemoryText?: string | null;
  onConnectCloudSync?: () => void;
  onUploadFile: (file: { name: string; mimeType: string; base64?: string; textContent?: string }) => void;
  onOpenMemoryVault: () => void;
  onOpenProtocols: () => void;
}

export const FileAccessCard: React.FC<FileAccessCardProps> = ({
  memoryCount,
  cloudUserEmail,
  lastSavedMemoryText,
  onConnectCloudSync,
  onUploadFile,
  onOpenMemoryVault,
  onOpenProtocols,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isImage = file.type.startsWith('image/');
    const reader = new FileReader();

    if (isImage) {
      reader.onload = () => {
        const result = reader.result as string;
        onUploadFile({
          name: file.name,
          mimeType: file.type || 'image/png',
          base64: result.split(',')[1],
        });
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => {
        const textContent = typeof reader.result === 'string' ? reader.result : '';
        onUploadFile({
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: textContent.slice(0, 18000),
        });
      };
      reader.readAsText(file);
    }

    audioManager.playHudChirp('engage');
    e.target.value = '';
  };

  const slots = [
    {
      id: 'upload',
      label: 'Upload File',
      sub: 'Image or Doc',
      icon: FileText,
      onClick: () => {
        audioManager.playHudChirp('click');
        fileInputRef.current?.click();
      },
      title: 'Upload image, code, or text file for JARVIS analysis',
    },
    {
      id: 'memory',
      label: 'Memory Bank',
      sub: `${memoryCount} saved`,
      icon: Cpu,
      onClick: () => {
        audioManager.playHudChirp('click');
        onOpenMemoryVault();
      },
      title: 'Inspect and manage persistent Memory Bank',
    },
    {
      id: 'protocols',
      label: 'Protocols',
      sub: 'Tasks & Tools',
      icon: FileSpreadsheet,
      onClick: () => {
        audioManager.playHudChirp('click');
        onOpenProtocols();
      },
      title: 'Open System Protocols, Tasks, Code Sandbox & Personas',
    },
  ];

  return (
    <section className="hud-glass-card glass-sheen rounded-2xl p-2 sm:p-3 xl:p-3.5 shrink-0 overflow-hidden">
      <div className="holo-scan-beam" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.txt,.md,.json,.csv,.js,.ts,.tsx,.py,.html,.css,.log"
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="flex items-center justify-between mb-1.5 sm:mb-2.5 gap-2 relative z-10">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs sm:text-sm font-bold tracking-wide text-[#F5F2EB] shrink-0">
            Files &amp; Memory
          </h2>
          {cloudUserEmail ? (
            <button
              type="button"
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenMemoryVault();
              }}
              className="px-2 py-0.5 rounded-md hud-glass-subtle border border-[#FFB000]/45 text-[10px] font-medium text-[#FFD54F] flex items-center gap-1 truncate cursor-pointer"
              title={`Real-Time Cloud Memory Synced (${cloudUserEmail})`}
            >
              <Cloud className="w-3 h-3 shrink-0" />
              <span className="truncate">Cloud Synced</span>
            </button>
          ) : onConnectCloudSync ? (
            <button
              type="button"
              onClick={() => {
                audioManager.playHudChirp('click');
                onConnectCloudSync();
              }}
              className="px-2 py-0.5 rounded-md hud-glass-subtle hover:border-[#FFD54F] text-[10px] font-medium text-[#9CA3AF] hover:text-[#FFD54F] flex items-center gap-1 cursor-pointer"
              title="Enable Real-Time Cloud Long-Term Memory Sync"
            >
              <CloudOff className="w-3 h-3 shrink-0" />
              <span>Sync Cloud</span>
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            audioManager.playHudChirp('click');
            onOpenMemoryVault();
          }}
          className="text-[#9CA3AF] hover:text-[#FFD54F] transition-colors p-0.5 sm:p-1 rounded-lg hover:bg-[#FFB000]/10 cursor-pointer shrink-0"
          title="Open Memory & Files Vault"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 relative z-10">
        {slots.map((slot) => {
          const Icon = slot.icon;
          return (
            <button
              key={slot.id}
              type="button"
              onClick={slot.onClick}
              title={slot.title}
              className="group flex flex-col items-center text-center cursor-pointer focus:outline-none min-w-0"
            >
              <div className="w-full h-9 sm:h-11 xl:h-[58px] slot-3d-tile hud-glass-tile rounded-xl group-hover:border-[#FFD54F] group-hover:bg-[#FFB000]/12 flex items-center justify-center group-hover:shadow-[0_0_22px_rgba(255,176,0,0.32)]">
                <Icon
                  className="w-4 h-4 sm:w-5 sm:h-5 xl:w-6 xl:h-6 text-[#FFB000] group-hover:text-[#FFD54F] group-hover:scale-105 transition-transform drop-shadow-[0_0_8px_rgba(255,176,0,0.55)]"
                  strokeWidth={1.6}
                />
              </div>
              <span className="mt-1 text-[11px] sm:text-xs font-semibold text-[#F5F2EB] group-hover:text-[#FFD54F] truncate max-w-full">
                {slot.label}
              </span>
              <span className="hud-short-hide text-[10px] sm:text-[11px] text-[#9CA3AF] tabular-nums truncate max-w-full">
                {slot.sub}
              </span>
            </button>
          );
        })}
      </div>

      {lastSavedMemoryText && (
        <div
          onClick={onOpenMemoryVault}
          className="hud-short-hide mt-2 px-2.5 py-1 rounded-lg hud-glass-subtle hover:border-[#FFD54F]/50 text-[10px] sm:text-[11px] text-[#9CA3AF] flex items-center gap-1.5 cursor-pointer truncate relative z-10"
          title={`Latest long-term memory: ${lastSavedMemoryText}`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#FFB000] animate-pulse shrink-0" />
          <span className="text-[#FFD54F] font-semibold shrink-0">Saved:</span>
          <span className="truncate text-[#F5F2EB]/90">{lastSavedMemoryText}</span>
        </div>
      )}
    </section>
  );
};
