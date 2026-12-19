import type { RefObject } from "react";
import { Mic, MicOff, PhoneOff, UserRound, Users, Video, VideoOff } from "lucide-react";
import type { ConferenciaAoVivo } from "@/hooks/use-ramal-confbridge-monitor";
import { Button } from "@/components/ui/button";

type Props = {
  active: boolean;
  conference: ConferenciaAoVivo | null;
  title: string;
  endpoint: string;
  name: string;
  duration: string;
  localVideoRef: RefObject<HTMLVideoElement | null>;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  cameraOn: boolean;
  remoteVideo: boolean;
  cameraPending: boolean;
  cameraError: string;
  muted: boolean;
  onHold: boolean;
  onCamera: () => void;
  onMute: () => void;
  onLeave: () => void;
};

export function RamalMeeting({
  active,
  conference,
  title,
  endpoint,
  name,
  duration,
  localVideoRef,
  remoteVideoRef,
  cameraOn,
  remoteVideo,
  cameraPending,
  cameraError,
  muted,
  onHold,
  onCamera,
  onMute,
  onLeave,
}: Props) {
  const participants = conference?.participantes ?? [];
  const self = participants.find((p) => {
    const match = /^PJSIP\/(.+?)-[0-9a-f]{8,16}$/i.exec(p.canal);
    return match?.[1]?.replace(/-(web|mobile)$/i, "") === endpoint;
  });
  const others = participants.filter((p) => p !== self);
  const visible = active && Boolean(conference || cameraOn || remoteVideo);

  return (
    <section
      aria-label={conference ? "Reunião em andamento" : "Vídeo da chamada"}
      className={
        visible ? "overflow-hidden rounded-2xl bg-slate-950 text-white shadow-lg" : "hidden"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{title}</h2>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Em andamento <span aria-hidden="true">·</span> {duration}
          </p>
        </div>
        {conference && (
          <span className="flex items-center gap-2 text-sm text-slate-300">
            <Users className="h-4 w-4" /> {participants.length}{" "}
            {participants.length === 1 ? "participante" : "participantes"}
          </span>
        )}
      </div>
      <div className="grid max-h-[58vh] grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3 overflow-y-auto px-3 pb-3 sm:px-6">
        <div
          className={`relative flex aspect-video max-h-[52vh] min-w-0 items-center justify-center overflow-hidden rounded-xl bg-slate-800 ${self?.falando && !muted && !self.mutado ? "ring-2 ring-emerald-400 ring-inset" : ""}`}
        >
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            aria-label="Sua câmera"
            className={
              cameraOn ? "absolute inset-0 h-full w-full -scale-x-100 object-cover" : "hidden"
            }
          />
          {!cameraOn && <Avatar name={name} />}
          <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-8">
            <span className="truncate text-sm font-medium">{name} (você)</span>
            {(muted || self?.mutado) && (
              <MicOff className="h-4 w-4 shrink-0" aria-label="Microfone silenciado" />
            )}
          </div>
        </div>
        <div
          className={
            remoteVideo
              ? "relative aspect-video max-h-[52vh] min-w-0 overflow-hidden rounded-xl bg-black"
              : "hidden"
          }
        >
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            aria-label={conference ? "Vídeo recebido da sala" : "Vídeo remoto"}
            className="h-full w-full object-contain"
          />
          <span className="absolute bottom-3 left-3 rounded-md bg-black/65 px-2 py-1 text-sm">
            {conference ? "Vídeo da sala" : "Vídeo remoto"}
          </span>
        </div>
        {others.map((participant) => {
          const label = participant.nome || participant.numero || participant.canal;
          return (
            <div
              key={participant.canal}
              className={`relative flex aspect-video max-h-[52vh] min-w-0 items-center justify-center overflow-hidden rounded-xl bg-slate-800 ${participant.falando && !participant.mutado ? "ring-2 ring-emerald-400 ring-inset" : ""}`}
            >
              <Avatar name={label} />
              <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between gap-2 px-3 pb-3 text-sm">
                <span className="truncate">{label}</span>
                {participant.mutado ? (
                  <MicOff className="h-4 w-4 shrink-0" aria-label="Microfone silenciado" />
                ) : participant.falando ? (
                  <Mic className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Falando" />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {cameraError && (
        <p role="alert" className="px-5 pt-2 text-center text-sm text-rose-300">
          {cameraError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-white/10 px-4 py-4">
        <Button
          type="button"
          variant="ghost"
          onClick={onMute}
          aria-pressed={muted}
          className={`h-12 rounded-full px-4 ${muted ? "bg-rose-200 text-rose-950 hover:bg-rose-100" : "bg-slate-700 text-white hover:bg-slate-600 hover:text-white"}`}
        >
          {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          <span className="hidden sm:inline">{muted ? "Ativar microfone" : "Silenciar"}</span>
          <span className="sr-only sm:hidden">{muted ? "Ativar microfone" : "Silenciar"}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={onCamera}
          disabled={cameraPending || onHold}
          aria-pressed={cameraOn}
          className={`h-12 rounded-full px-4 ${cameraOn ? "bg-slate-700 text-white hover:bg-slate-600 hover:text-white" : "bg-rose-200 text-rose-950 hover:bg-rose-100"}`}
        >
          {cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
          {cameraPending ? "Aguarde…" : cameraOn ? "Desligar câmera" : "Ativar câmera"}
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={onLeave}
          className="h-12 rounded-full px-5"
        >
          <PhoneOff className="h-5 w-5" /> {conference ? "Sair da reunião" : "Desligar"}
        </Button>
      </div>
    </section>
  );
}

function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex size-20 items-center justify-center rounded-full bg-slate-600 text-3xl font-medium text-slate-100 sm:size-24"
    >
      {initials || <UserRound className="size-9" />}
    </span>
  );
}
